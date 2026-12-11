import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Flex, NativeSelect, Stack, Text } from '@chakra-ui/react'
import { addDays, format } from 'date-fns'
import { fr } from 'date-fns/locale'
import { AccessibleSelect, PrimaryButton, StatusPill } from '@/components/ui'
import { getShifts } from '@/services/shiftService'
import { getContractsForEmployer, type ContractWithEmployee } from '@/services/contractService'
import { getAbsencesForEmployer } from '@/services/absenceService'
import { createReplacementShifts, getReplacementLinks } from '@/services/replacementService'
import { buildReplacementPlan, computeHoursOwed, isJustifiedSickLeave, type ReplacementLink } from '@/lib/absence/replacement'
import { formatCurrency } from '@/lib/compliance'
import type { AbsenceForValidation } from '@/lib/compliance'
import { toaster } from '@/lib/toaster'
import { logger } from '@/lib/logger'
import type { Absence, Shift } from '@/types'

const fmtHours = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(2).replace('.', ',')} h`

const nameOf = (c?: ContractWithEmployee) =>
  c?.employee ? `${c.employee.firstName} ${c.employee.lastName}`.trim() : 'Auxiliaire'

interface Props {
  absence: Absence
  employerId: string
}

/**
 * Remplacement d'une absence approuvée : attribution des interventions annulées
 * à d'autres auxiliaires + heures dues par l'absent à ses remplaçants.
 */
export function AbsenceReplacementSection({ absence, employerId }: Props) {
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [shifts, setShifts] = useState<Shift[]>([])
  const [contracts, setContracts] = useState<ContractWithEmployee[]>([])
  const [absences, setAbsences] = useState<Absence[]>([])
  const [approvedAbsences, setApprovedAbsences] = useState<AbsenceForValidation[]>([])
  const [links, setLinks] = useState<ReplacementLink[]>([])
  const [assignments, setAssignments] = useState<Record<string, string | null>>({})

  const load = useCallback(async () => {
    setIsLoading(true)
    try {
      // ±7 jours : repos hebdo / journalier et 48 h/semaine du remplaçant
      const [s, c, a, l] = await Promise.all([
        getShifts(employerId, 'employer', addDays(new Date(absence.startDate), -7), addDays(new Date(absence.endDate), 7)),
        getContractsForEmployer(employerId),
        getAbsencesForEmployer(employerId),
        getReplacementLinks(employerId),
      ])
      setShifts(s)
      setContracts(c)
      setAbsences(a)
      setApprovedAbsences(a.filter((x) => x.status === 'approved').map((x) => ({
        id: x.id,
        employeeId: x.employeeId,
        absenceType: x.absenceType,
        startDate: new Date(x.startDate),
        endDate: new Date(x.endDate),
        status: x.status,
      })))
      setLinks(l)
      setAssignments({})
    } catch (err) {
      logger.error('Erreur chargement remplacement:', err)
    } finally {
      setIsLoading(false)
    }
  }, [absence.startDate, absence.endDate, employerId])

  useEffect(() => { load() }, [load])

  const { toCover, covered } = useMemo(() => {
    const from = format(new Date(absence.startDate), 'yyyy-MM-dd')
    const to = format(new Date(absence.endDate), 'yyyy-MM-dd')
    const cancelled = shifts.filter((s) => {
      const d = format(new Date(s.date), 'yyyy-MM-dd')
      return s.employeeId === absence.employeeId && s.status === 'cancelled' && d >= from && d <= to
    })
    const activeReplacement = new Map(
      shifts.filter((s) => s.replacesShiftId && s.status !== 'cancelled').map((s) => [s.replacesShiftId!, s])
    )
    return {
      toCover: cancelled.filter((s) => !activeReplacement.has(s.id)),
      covered: cancelled.flatMap((s) => {
        const r = activeReplacement.get(s.id)
        return r ? [{ original: s, replacement: r }] : []
      }),
    }
  }, [shifts, absence])

  const candidates = useMemo(
    () => contracts.filter((c) => c.employeeId && c.employeeId !== absence.employeeId),
    [contracts, absence.employeeId],
  )
  const contractById = new Map(contracts.map((c) => [c.id, c]))
  const nameByEmployee = new Map(contracts.map((c) => [c.employeeId, nameOf(c)]))

  const plan = useMemo(() => buildReplacementPlan({
    shiftsToCover: toCover,
    assignments,
    contracts: candidates,
    existingShifts: shifts,
    approvedAbsences,
  }), [toCover, assignments, candidates, shifts, approvedAbsences])

  const owed = computeHoursOwed(links, absences).filter(
    (o) => o.debtorEmployeeId === absence.employeeId || o.creditorEmployeeId === absence.employeeId
  )

  const assignAll = (contractId: string) =>
    setAssignments(Object.fromEntries(toCover.map((s) => [s.id, contractId || null])))

  const toCreate = plan.lines.filter((l) => l.contractId && !l.blocked)

  const handleCreate = async () => {
    setIsSubmitting(true)
    try {
      const { created, failed } = await createReplacementShifts(
        toCreate.map((l) => ({ shift: l.shift, contractId: l.contractId! }))
      )
      if (failed > 0) {
        toaster.error({ title: `${created} remplacement(s) créé(s), ${failed} en échec` })
      } else {
        toaster.success({ title: `${created} intervention(s) de remplacement créée(s)` })
      }
      await load()
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading) return <Text fontSize="sm" color="text.muted">Chargement du remplacement…</Text>

  const options = candidates.map((c) => ({ value: c.id, label: nameOf(c) }))

  return (
    <Stack gap={4}>
      <Text fontWeight="semibold">Remplacement</Text>

      {toCover.length === 0 && covered.length === 0 && (
        <Text fontSize="sm" color="text.muted">Aucune intervention annulée sur cette période.</Text>
      )}

      {toCover.length > 0 && (
        <>
          <Flex gap={4} wrap="wrap" fontSize="sm">
            <Text>À couvrir : <strong>{fmtHours(plan.totalHours)}</strong></Text>
            <Text>Couvertes : <strong>{fmtHours(plan.coveredHours)}</strong></Text>
            <Text color={plan.uncoveredHours > 0 ? 'warning.fg' : undefined}>
              Restant : <strong>{fmtHours(plan.uncoveredHours)}</strong>
            </Text>
          </Flex>

          {candidates.length === 0 ? (
            <Text fontSize="sm" color="text.muted">Aucun autre auxiliaire avec un contrat actif.</Text>
          ) : (
            <AccessibleSelect
              label="Remplaçant pour toutes les interventions"
              placeholder="Choisir un auxiliaire"
              options={options}
              onChange={(e) => assignAll(e.target.value)}
            />
          )}

          <Stack gap={2}>
            {plan.lines.map((line) => {
              const firstError = line.compliance?.errors[0]?.message
              const hasWarnings = !!line.compliance?.warnings.length
              return (
                <Box key={line.shift.id} p={3} borderWidth="1px" borderColor="border.default" borderRadius="10px">
                  <Flex justify="space-between" align="center" gap={3} wrap="wrap">
                    <Box>
                      <Text fontSize="sm" fontWeight="medium">
                        {format(new Date(line.shift.date), 'EEE d MMM', { locale: fr })} · {line.shift.startTime.slice(0, 5)}–{line.shift.endTime.slice(0, 5)}
                      </Text>
                      <Text fontSize="xs" color="text.muted">
                        {fmtHours(line.hours)}{line.pay ? ` · ${formatCurrency(line.pay.totalPay)}` : ''}
                      </Text>
                    </Box>
                    <Flex align="center" gap={2}>
                      {line.contractId && (
                        <StatusPill size="sm" variant={line.blocked ? 'danger' : hasWarnings ? 'pending' : 'success'}>
                          {line.blocked ? 'Non conforme' : hasWarnings ? 'Avertissement' : 'Conforme'}
                        </StatusPill>
                      )}
                      <NativeSelect.Root size="sm" w="180px">
                        <NativeSelect.Field
                          aria-label={`Remplaçant du ${format(new Date(line.shift.date), 'd MMMM', { locale: fr })}`}
                          value={line.contractId ?? ''}
                          onChange={(e) => setAssignments((a) => ({ ...a, [line.shift.id]: e.target.value || null }))}
                        >
                          <option value="">Non couvert</option>
                          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </NativeSelect.Field>
                        <NativeSelect.Indicator />
                      </NativeSelect.Root>
                    </Flex>
                  </Flex>
                  {firstError && <Text mt={2} fontSize="xs" color="danger.fg">{firstError}</Text>}
                </Box>
              )
            })}
          </Stack>

          {plan.byReplacement.length > 0 && (
            <Box p={3} bg="bg.muted" borderRadius="10px">
              <Stack gap={2} fontSize="sm">
                {plan.byReplacement.map((r) => {
                  const beyond = r.weeks.filter((w) => w.hoursBeyondContract > 0)
                  return (
                    <Box key={r.contractId}>
                      <Text>
                        <strong>{nameOf(contractById.get(r.contractId))}</strong> : +{fmtHours(r.hours)} · coût estimé {formatCurrency(r.cost)}
                      </Text>
                      {beyond.map((w) => (
                        <Text key={w.weekStart.toISOString()} fontSize="xs" color="warning.fg">
                          Semaine du {format(w.weekStart, 'd MMM', { locale: fr })} : {fmtHours(w.hoursBeyondContract)} au-delà de son contrat ({fmtHours(contractById.get(r.contractId)!.weeklyHours)}/sem.)
                        </Text>
                      ))}
                    </Box>
                  )
                })}
                <Text fontWeight="semibold">Coût total estimé : {formatCurrency(plan.totalCost)}</Text>
              </Stack>
            </Box>
          )}

          <PrimaryButton onClick={handleCreate} disabled={toCreate.length === 0 || isSubmitting} loading={isSubmitting}>
            Créer {toCreate.length} intervention{toCreate.length > 1 ? 's' : ''} de remplacement
          </PrimaryButton>
        </>
      )}

      {covered.length > 0 && (
        <Stack gap={1} fontSize="sm">
          <Text color="text.muted">Déjà couvertes :</Text>
          {covered.map(({ original, replacement }) => (
            <Text key={original.id}>
              {format(new Date(original.date), 'EEE d MMM', { locale: fr })} · {original.startTime.slice(0, 5)}–{original.endTime.slice(0, 5)} → {replacement.employeeName ?? nameByEmployee.get(replacement.employeeId)}
            </Text>
          ))}
        </Stack>
      )}

      {absence.absenceType === 'sick' && (
        <Text fontSize="sm" color="text.secondary">
          {isJustifiedSickLeave(absence)
            ? 'Arrêt maladie justifié : les heures remplacées pendant l\'arrêt ne sont pas dues.'
            : 'Sans justificatif médical, les heures remplacées seront dues par l\'auxiliaire absent.'}
        </Text>
      )}

      {owed.length > 0 && (
        <Box p={3} bg="brand.subtle" borderRadius="10px">
          <Text fontSize="sm" fontWeight="semibold" mb={1}>Heures dues</Text>
          {owed.map((o) => (
            <Text key={`${o.debtorEmployeeId}-${o.creditorEmployeeId}`} fontSize="sm">
              {nameByEmployee.get(o.debtorEmployeeId) ?? 'Auxiliaire'} doit <strong>{fmtHours(o.hours)}</strong> à {nameByEmployee.get(o.creditorEmployeeId) ?? 'Auxiliaire'}
            </Text>
          ))}
        </Box>
      )}
    </Stack>
  )
}
