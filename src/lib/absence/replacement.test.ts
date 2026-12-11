import { describe, it, expect } from 'vitest'
import { buildReplacementPlan, computeHoursOwed } from './replacement'
import type { Shift } from '@/types'

const pay = {
  basePay: 0, sundayMajoration: 0, holidayMajoration: 0, nightMajoration: 0,
  overtimeMajoration: 0, presenceResponsiblePay: 0, nightPresenceAllowance: 0, totalPay: 0,
}

function shift(over: Partial<Shift> & { id: string }): Shift {
  return {
    contractId: 'c-a',
    employeeId: 'emp-a',
    date: new Date(2026, 11, 15), // mardi 15/12/2026
    startTime: '09:00',
    endTime: '13:00',
    breakDuration: 0,
    tasks: [],
    shiftType: 'effective',
    isRequalified: false,
    status: 'cancelled',
    computedPay: pay,
    validatedByEmployer: false,
    validatedByEmployee: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  }
}

const contractB = { id: 'c-b', employeeId: 'emp-b', weeklyHours: 10, hourlyRate: 15 }

describe('buildReplacementPlan', () => {
  it('compte tout en non couvert sans remplaçant', () => {
    const plan = buildReplacementPlan({
      shiftsToCover: [shift({ id: 's1' }), shift({ id: 's2', date: new Date(2026, 11, 16) })],
      assignments: {},
      contracts: [contractB],
      existingShifts: [],
      approvedAbsences: [],
    })
    expect(plan.totalHours).toBe(8)
    expect(plan.uncoveredHours).toBe(8)
    expect(plan.byReplacement).toEqual([])
  })

  it('calcule coût et heures au-delà du contrat du remplaçant', () => {
    const plan = buildReplacementPlan({
      shiftsToCover: [shift({ id: 's1' })],
      assignments: { s1: 'c-b' },
      contracts: [contractB],
      // B a déjà 8 h cette semaine (lundi), contrat 10 h → +4 h = 2 h au-delà
      existingShifts: [shift({ id: 'x', contractId: 'c-b', employeeId: 'emp-b', status: 'planned', date: new Date(2026, 11, 14), startTime: '08:00', endTime: '16:00' })],
      approvedAbsences: [],
    })
    expect(plan.coveredHours).toBe(4)
    expect(plan.uncoveredHours).toBe(0)
    expect(plan.totalCost).toBeGreaterThan(0)
    expect(plan.byReplacement[0]).toMatchObject({ employeeId: 'emp-b', hours: 4 })
    expect(plan.byReplacement[0].weeks[0]).toMatchObject({ plannedHours: 8, addedHours: 4, hoursBeyondContract: 2 })
  })

  it('bloque une ligne en chevauchement avec le planning du remplaçant', () => {
    const plan = buildReplacementPlan({
      shiftsToCover: [shift({ id: 's1' })],
      assignments: { s1: 'c-b' },
      contracts: [contractB],
      existingShifts: [shift({ id: 'x', contractId: 'c-b', employeeId: 'emp-b', status: 'planned', startTime: '10:00', endTime: '12:00' })],
      approvedAbsences: [],
    })
    expect(plan.lines[0].blocked).toBe(true)
    expect(plan.coveredHours).toBe(0)
  })

  it('ignore les interventions annulées du remplaçant', () => {
    const plan = buildReplacementPlan({
      shiftsToCover: [shift({ id: 's1' })],
      assignments: { s1: 'c-b' },
      contracts: [contractB],
      existingShifts: [shift({ id: 'x', contractId: 'c-b', employeeId: 'emp-b', status: 'cancelled' })],
      approvedAbsences: [],
    })
    expect(plan.lines[0].blocked).toBe(false)
    expect(plan.coveredHours).toBe(4)
  })

  it('compte une garde 24h complète pour 24 h', () => {
    const plan = buildReplacementPlan({
      shiftsToCover: [shift({ id: 's1', shiftType: 'guard_24h', startTime: '08:00', endTime: '08:00' })],
      assignments: {},
      contracts: [],
      existingShifts: [],
      approvedAbsences: [],
    })
    expect(plan.totalHours).toBe(24)
  })
})

describe('computeHoursOwed', () => {
  const link = (replaced: string, replacement: string, startTime: string, endTime: string, date = '2026-03-10') => ({
    replacedEmployeeId: replaced, replacementEmployeeId: replacement, date,
    startTime, endTime, breakDuration: 0, shiftType: 'effective' as const,
  })
  const sick = (justificationUrl?: string) => ({
    employeeId: 'emp-a', absenceType: 'sick' as const, status: 'approved' as const, justificationUrl,
    startDate: new Date(2026, 2, 9), endDate: new Date(2026, 2, 11),
  })

  it('arrêt maladie justifié → heures remplacées non dues', () => {
    expect(computeHoursOwed([link('emp-a', 'emp-b', '08:00', '15:00')], [sick('arret.pdf')])).toEqual([])
  })

  it('arrêt maladie sans justificatif → heures dues', () => {
    expect(computeHoursOwed([link('emp-a', 'emp-b', '08:00', '15:00')], [sick()]))
      .toEqual([{ debtorEmployeeId: 'emp-a', creditorEmployeeId: 'emp-b', hours: 7 }])
  })

  it('remplacement hors des dates de l\'arrêt → heures dues', () => {
    expect(computeHoursOwed([link('emp-a', 'emp-b', '08:00', '15:00', '2026-03-12')], [sick('arret.pdf')]))
      .toEqual([{ debtorEmployeeId: 'emp-a', creditorEmployeeId: 'emp-b', hours: 7 }])
  })

  it('A doit à B les heures que B a couvertes, net des heures rendues', () => {
    expect(computeHoursOwed([
      link('emp-a', 'emp-b', '08:00', '15:00'), // B remplace A 7 h
      link('emp-b', 'emp-a', '09:00', '12:00'), // A remplace B 3 h
    ])).toEqual([{ debtorEmployeeId: 'emp-a', creditorEmployeeId: 'emp-b', hours: 4 }])
  })

  it('solde nul → aucune dette', () => {
    expect(computeHoursOwed([
      link('emp-a', 'emp-b', '09:00', '12:00'),
      link('emp-b', 'emp-a', '09:00', '12:00'),
    ])).toEqual([])
  })
})
