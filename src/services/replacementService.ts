import { supabase } from '@/lib/supabase/client'
import { logger } from '@/lib/logger'
import { createShift } from '@/services/shiftService'
import type { ReplacementLink } from '@/lib/absence/replacement'
import type { Shift } from '@/types'

/**
 * Crée les interventions de remplacement : copie de l'intervention annulée
 * sur le contrat du remplaçant, liée via replaces_shift_id.
 */
export async function createReplacementShifts(
  lines: Array<{ shift: Shift; contractId: string }>
): Promise<{ created: number; failed: number }> {
  let created = 0
  let failed = 0
  for (const { shift, contractId } of lines) {
    try {
      await createShift(contractId, {
        date: new Date(shift.date),
        startTime: shift.startTime,
        endTime: shift.endTime,
        breakDuration: shift.breakDuration,
        tasks: shift.tasks,
        notes: shift.notes,
        hasNightAction: shift.hasNightAction,
        shiftType: shift.shiftType,
        nightInterventionsCount: shift.nightInterventionsCount,
        isRequalified: shift.isRequalified,
        effectiveHours: shift.effectiveHours,
        guardSegments: shift.guardSegments,
        replacesShiftId: shift.id,
      })
      created++
    } catch (err) {
      logger.error('Erreur création remplacement:', err)
      failed++
    }
  }
  return { created, failed }
}

/**
 * Remplacements actifs de l'équipe d'un employeur, pour le solde d'heures dues.
 */
export async function getReplacementLinks(employerId: string): Promise<ReplacementLink[]> {
  const { data: replacements, error } = await supabase
    .from('shifts')
    .select('start_time, end_time, break_duration, shift_type, replaces_shift_id, contract:contracts!inner(employer_id, employee_id)')
    .eq('contract.employer_id', employerId)
    .not('replaces_shift_id', 'is', null)
    .neq('status', 'cancelled')

  if (error) {
    logger.error('Erreur récupération remplacements:', error)
    return []
  }
  if (!replacements?.length) return []

  type Row = {
    start_time: string
    end_time: string
    break_duration: number | null
    shift_type: Shift['shiftType']
    replaces_shift_id: string
    contract: { employee_id: string | null } | null
  }
  const rows = replacements as unknown as Row[]

  const { data: originals, error: origError } = await supabase
    .from('shifts')
    .select('id, date, contract:contracts!inner(employee_id)')
    .in('id', rows.map((r) => r.replaces_shift_id))

  if (origError) {
    logger.error('Erreur récupération interventions remplacées:', origError)
    return []
  }

  const originalById = new Map(
    ((originals ?? []) as unknown as Array<{ id: string; date: string; contract: { employee_id: string | null } | null }>)
      .map((o) => [o.id, o])
  )

  return rows.flatMap((r) => {
    const original = originalById.get(r.replaces_shift_id)
    const replaced = original?.contract?.employee_id
    const replacement = r.contract?.employee_id
    if (!original || !replaced || !replacement) return []
    return [{
      replacedEmployeeId: replaced,
      replacementEmployeeId: replacement,
      date: original.date,
      startTime: r.start_time,
      endTime: r.end_time,
      breakDuration: r.break_duration ?? 0,
      shiftType: r.shift_type,
    }]
  })
}
