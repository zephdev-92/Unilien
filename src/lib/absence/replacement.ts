/**
 * Remplacement d'absence : calcule le plan de couverture des interventions
 * annulées par l'absence approuvée d'un auxiliaire.
 *
 * Pur (sans I/O) : heures à couvrir, conformité IDCC 3239 de chaque ligne pour
 * son remplaçant, coût estimé et impact sur la semaine contractuelle du remplaçant.
 */
import { format, parseISO } from 'date-fns'
import {
  validateShift,
  calculateShiftPay,
  calculateShiftDuration,
  getWeekStart,
  countsForCompliance,
} from '@/lib/compliance'
import { getEffectiveHours } from '@/lib/compliance/utils'
import type { ShiftForValidation, AbsenceForValidation } from '@/lib/compliance'
import type { Absence, ComplianceResult, ComputedPay, Contract, Shift } from '@/types'

export interface ReplacementLine {
  shift: Shift
  contractId: string | null
  /** Temps de présence à couvrir (garde 24h complète = 24 h) */
  hours: number
  pay: ComputedPay | null
  compliance: ComplianceResult | null
  /** Non conforme pour ce remplaçant : ne sera pas créée */
  blocked: boolean
}

export interface ReplacementWeekImpact {
  weekStart: Date
  /** Heures effectives déjà planifiées cette semaine (hors remplacement) */
  plannedHours: number
  addedHours: number
  /** Heures ajoutées qui dépassent l'horaire hebdomadaire du contrat */
  hoursBeyondContract: number
}

export interface ReplacementSummary {
  contractId: string
  employeeId: string
  hours: number
  cost: number
  weeks: ReplacementWeekImpact[]
}

export interface ReplacementPlan {
  lines: ReplacementLine[]
  totalHours: number
  coveredHours: number
  uncoveredHours: number
  totalCost: number
  byReplacement: ReplacementSummary[]
}

type ReplacementContract = Pick<Contract, 'id' | 'employeeId' | 'weeklyHours' | 'hourlyRate'>

function presenceHours(shift: Pick<Shift, 'startTime' | 'endTime' | 'breakDuration' | 'shiftType'>): number {
  const minutes = calculateShiftDuration(shift.startTime, shift.endTime, shift.breakDuration)
  // Garde 24h : début = fin → durée calculée 0, en réalité 24 h
  if (minutes === 0 && shift.shiftType === 'guard_24h') return 24
  return minutes / 60
}

function toValidation(shift: Shift, contractId: string, employeeId: string): ShiftForValidation {
  return {
    contractId,
    employeeId,
    date: new Date(shift.date),
    startTime: shift.startTime,
    endTime: shift.endTime,
    breakDuration: shift.breakDuration,
    hasNightAction: shift.hasNightAction,
    shiftType: shift.shiftType,
    nightInterventionsCount: shift.nightInterventionsCount,
    guardSegments: shift.guardSegments,
  }
}

const weekKey = (date: Date) => format(getWeekStart(date), 'yyyy-MM-dd')
const round2 = (n: number) => Math.round(n * 100) / 100

export function buildReplacementPlan({
  shiftsToCover,
  assignments,
  contracts,
  existingShifts,
  approvedAbsences,
}: {
  /** Interventions annulées de l'auxiliaire absent, encore non couvertes */
  shiftsToCover: Shift[]
  /** shiftId → contrat du remplaçant (null = non couvert) */
  assignments: Record<string, string | null>
  contracts: ReplacementContract[]
  /** Interventions de l'équipe autour de la période (toutes statuts confondus) */
  existingShifts: Shift[]
  approvedAbsences: AbsenceForValidation[]
}): ReplacementPlan {
  const contractById = new Map(contracts.map((c) => [c.id, c]))

  // Les interventions annulées n'occupent personne
  const pool: ShiftForValidation[] = existingShifts
    .filter((s) => countsForCompliance(s) && s.employeeId)
    .map((s) => ({ ...toValidation(s, s.contractId, s.employeeId!), id: s.id }))

  const sorted = [...shiftsToCover].sort((a, b) =>
    new Date(a.date).getTime() - new Date(b.date).getTime() || a.startTime.localeCompare(b.startTime))

  const lines: ReplacementLine[] = sorted.map((shift) => {
    const hours = presenceHours(shift)
    const contract = contractById.get(assignments[shift.id] ?? '')
    if (!contract?.employeeId) {
      return { shift, contractId: null, hours, pay: null, compliance: null, blocked: false }
    }
    const candidate = toValidation(shift, contract.id, contract.employeeId)
    const compliance = validateShift(candidate, pool, approvedAbsences)
    const sameEmployee = pool.filter((s) => s.employeeId === contract.employeeId)
    const pay = calculateShiftPay(candidate, contract, sameEmployee)
    const blocked = !compliance.valid
    // Les lignes acceptées comptent pour la conformité des suivantes (repos, 48h…)
    if (!blocked) pool.push(candidate)
    return { shift, contractId: contract.id, hours, pay, compliance, blocked }
  })

  const accepted = lines.filter((l) => l.contractId && !l.blocked)

  const byReplacement: ReplacementSummary[] = []
  for (const contractId of new Set(accepted.map((l) => l.contractId!))) {
    const contract = contractById.get(contractId)!
    const own = accepted.filter((l) => l.contractId === contractId)

    const planned = new Map<string, number>()
    for (const s of existingShifts) {
      if (!countsForCompliance(s) || s.employeeId !== contract.employeeId) continue
      const k = weekKey(new Date(s.date))
      planned.set(k, (planned.get(k) ?? 0) + getEffectiveHours(s))
    }
    const added = new Map<string, number>()
    for (const l of own) {
      const k = weekKey(new Date(l.shift.date))
      added.set(k, (added.get(k) ?? 0) + getEffectiveHours(l.shift))
    }

    const weeks = [...added.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, add]) => {
      const before = planned.get(k) ?? 0
      const overBefore = Math.max(0, before - contract.weeklyHours)
      const overAfter = Math.max(0, before + add - contract.weeklyHours)
      return {
        weekStart: parseISO(k),
        plannedHours: round2(before),
        addedHours: round2(add),
        hoursBeyondContract: round2(overAfter - overBefore),
      }
    })

    byReplacement.push({
      contractId,
      employeeId: contract.employeeId!,
      hours: round2(own.reduce((t, l) => t + l.hours, 0)),
      cost: round2(own.reduce((t, l) => t + (l.pay?.totalPay ?? 0), 0)),
      weeks,
    })
  }

  const totalHours = lines.reduce((t, l) => t + l.hours, 0)
  const coveredHours = accepted.reduce((t, l) => t + l.hours, 0)
  return {
    lines,
    totalHours: round2(totalHours),
    coveredHours: round2(coveredHours),
    uncoveredHours: round2(totalHours - coveredHours),
    totalCost: round2(byReplacement.reduce((t, r) => t + r.cost, 0)),
    byReplacement,
  }
}

// ============================================
// Heures dues entre auxiliaires
// ============================================

export interface ReplacementLink {
  /** Auxiliaire absent : doit les heures */
  replacedEmployeeId: string
  /** Remplaçant : a avancé les heures */
  replacementEmployeeId: string
  /** Date de l'intervention remplacée ("yyyy-MM-dd") */
  date: string
  startTime: string
  endTime: string
  breakDuration: number
  shiftType: Shift['shiftType']
}

export interface HoursOwed {
  debtorEmployeeId: string
  creditorEmployeeId: string
  hours: number
}

type AbsenceLike = Pick<Absence, 'employeeId' | 'absenceType' | 'status' | 'justificationUrl' | 'startDate' | 'endDate'>

/**
 * Arrêt maladie approuvé ET justifié par le médecin : les heures remplacées
 * pendant l'arrêt ne sont pas dues par l'auxiliaire absent.
 */
export function isJustifiedSickLeave(absence: AbsenceLike): boolean {
  return absence.absenceType === 'sick' && absence.status === 'approved' && !!absence.justificationUrl
}

export function isDuringJustifiedSickLeave(employeeId: string, date: string, absences: AbsenceLike[]): boolean {
  return absences.some((a) =>
    a.employeeId === employeeId &&
    isJustifiedSickLeave(a) &&
    date >= format(new Date(a.startDate), 'yyyy-MM-dd') &&
    date <= format(new Date(a.endDate), 'yyyy-MM-dd')
  )
}

/**
 * Solde net par paire : si B remplace A 7 h puis A remplace B 3 h, A doit 4 h à B.
 * Les remplacements pendant un arrêt maladie justifié ne comptent pas.
 */
export function computeHoursOwed(links: ReplacementLink[], absences: AbsenceLike[] = []): HoursOwed[] {
  // Clé de paire ordonnée → heures dues par le premier au second (négatif = l'inverse)
  const balances = new Map<string, number>()
  for (const l of links) {
    if (l.replacedEmployeeId === l.replacementEmployeeId) continue
    if (isDuringJustifiedSickLeave(l.replacedEmployeeId, l.date, absences)) continue
    const [a, b] = [l.replacedEmployeeId, l.replacementEmployeeId].sort()
    const sign = l.replacedEmployeeId === a ? 1 : -1
    const key = `${a}|${b}`
    balances.set(key, (balances.get(key) ?? 0) + sign * presenceHours(l))
  }

  const result: HoursOwed[] = []
  for (const [key, balance] of balances) {
    const hours = round2(Math.abs(balance))
    if (hours === 0) continue
    const [a, b] = key.split('|')
    result.push(balance > 0
      ? { debtorEmployeeId: a, creditorEmployeeId: b, hours }
      : { debtorEmployeeId: b, creditorEmployeeId: a, hours })
  }
  return result.sort((x, y) => y.hours - x.hours)
}
