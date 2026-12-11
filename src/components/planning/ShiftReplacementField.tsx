import { useEffect, useMemo, useState } from 'react'
import { Stack, Text } from '@chakra-ui/react'
import { addDays, format } from 'date-fns'
import { AccessibleSelect, StatusPill } from '@/components/ui'
import { getShifts } from '@/services/shiftService'
import { getContractsForEmployer, type ContractWithEmployee } from '@/services/contractService'
import { getAbsencesForEmployer } from '@/services/absenceService'
import { buildReplacementPlan, isDuringJustifiedSickLeave } from '@/lib/absence/replacement'
import { formatCurrency } from '@/lib/compliance'
import type { AbsenceForValidation } from '@/lib/compliance'
import { logger } from '@/lib/logger'
import type { Absence, Shift } from '@/types'

const fmtHours = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(2).replace('.', ',')} h`
const nameOf = (c?: ContractWithEmployee) =>
  c?.employee ? `${c.employee.firstName} ${c.employee.lastName}`.trim() : 'Auxiliaire'

interface Props {
  /** Intervention avec les valeurs en cours d'édition */
  shift: Shift
  employerId: string
  value: string | null
  onChange: (contractId: string | null) => void
  /** Remonte le blocage conformité au parent (remplaçant non conforme) */
  onBlockedChange: (blocked: boolean) => void
}

/**
 * Choix d'un remplaçant quand une intervention passe en absent/annulé :
 * conformité IDCC 3239 pour le remplaçant + heures dues et coût.
 */
export function ShiftReplacementField({ shift, employerId, value, onChange, onBlockedChange }: Props) {
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [shifts, setShifts] = useState<Shift[]>([])
  const [contracts, setContracts] = useState<ContractWithEmployee[]>([])
  const [absences, setAbsences] = useState<AbsenceForValidation[]>([])
  const [rawAbsences, setRawAbsences] = useState<Absence[]>([])

  const day = new Date(shift.date).getTime()
  const key = `${employerId}:${day}`
  const isLoading = loadedKey !== key
  useEffect(() => {
    let cancelled = false
    Promise.all([
      getShifts(employerId, 'employer', addDays(day, -7), addDays(day, 7)),
      getContractsForEmployer(employerId),
      getAbsencesForEmployer(employerId),
    ])
      .then(([s, c, a]) => {
        if (cancelled) return
        setShifts(s)
        setContracts(c)
        setRawAbsences(a)
        setAbsences(a.filter((x) => x.status === 'approved').map((x) => ({
          id: x.id,
          employeeId: x.employeeId,
          absenceType: x.absenceType,
          startDate: new Date(x.startDate),
          endDate: new Date(x.endDate),
          status: x.status,
        })))
      })
      .catch((err) => logger.error('Erreur chargement remplaçants:', err))
      .finally(() => { if (!cancelled) setLoadedKey(`${employerId}:${day}`) })
    return () => { cancelled = true }
  }, [employerId, day])

  const existing = shifts.find((s) => s.replacesShiftId === shift.id && s.status !== 'cancelled')
  const candidates = useMemo(
    () => contracts.filter((c) => c.employeeId && c.employeeId !== shift.employeeId),
    [contracts, shift.employeeId],
  )

  const plan = useMemo(() => buildReplacementPlan({
    shiftsToCover: [shift],
    assignments: { [shift.id]: value },
    contracts: candidates,
    // L'intervention éditée ne compte pas dans le planning du remplaçant
    existingShifts: shifts.filter((s) => s.id !== shift.id),
    approvedAbsences: absences,
  }), [shift, value, candidates, shifts, absences])

  const line = plan.lines[0]
  const blocked = !!value && !!line?.blocked
  useEffect(() => { onBlockedChange(blocked) }, [blocked, onBlockedChange])

  if (isLoading) return <Text fontSize="sm" color="text.muted">Chargement des remplaçants…</Text>

  if (existing) {
    const c = contracts.find((x) => x.id === existing.contractId)
    return <Text fontSize="sm" color="text.secondary">Déjà remplacée par {nameOf(c)}.</Text>
  }

  if (candidates.length === 0) {
    return <Text fontSize="sm" color="text.muted">Aucun autre auxiliaire sous contrat pour remplacer.</Text>
  }

  const summary = plan.byReplacement[0]
  const beyond = summary?.weeks.reduce((t, w) => t + w.hoursBeyondContract, 0) ?? 0
  const absentName = nameOf(contracts.find((c) => c.employeeId === shift.employeeId))

  return (
    <Stack gap={2}>
      <AccessibleSelect
        label="Remplaçant"
        options={[{ value: '', label: 'Pas de remplaçant' }, ...candidates.map((c) => ({ value: c.id, label: nameOf(c) }))]}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      />
      {value && line && (
        <Stack gap={1} fontSize="sm">
          {line.blocked ? (
            <>
              <StatusPill size="sm" variant="danger">Non conforme</StatusPill>
              <Text color="danger.fg">{line.compliance?.errors[0]?.message}</Text>
            </>
          ) : (
            <>
              <StatusPill size="sm" variant={line.compliance?.warnings.length ? 'pending' : 'success'}>
                {line.compliance?.warnings.length ? 'Avertissement' : 'Conforme'}
              </StatusPill>
              <Text>
                {fmtHours(line.hours)} de remplacement · coût estimé {formatCurrency(line.pay?.totalPay ?? 0)}
              </Text>
              {beyond > 0 && (
                <Text color="warning.fg">{fmtHours(beyond)} au-delà de son contrat cette semaine</Text>
              )}
              <Text color="text.secondary">
                {isDuringJustifiedSickLeave(shift.employeeId ?? '', format(new Date(shift.date), 'yyyy-MM-dd'), rawAbsences)
                  ? 'Arrêt maladie justifié : aucune heure due.'
                  : `${absentName} devra ${fmtHours(line.hours)} à ${nameOf(contracts.find((c) => c.id === value))}.`}
              </Text>
            </>
          )}
        </Stack>
      )}
    </Stack>
  )
}
