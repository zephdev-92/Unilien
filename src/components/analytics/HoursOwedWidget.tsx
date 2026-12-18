import { useEffect, useState } from 'react'
import { Box, Stack, Text } from '@chakra-ui/react'
import { getReplacementLinks } from '@/services/replacementService'
import { getContractsForEmployer } from '@/services/contractService'
import { getAbsencesForEmployer } from '@/services/absenceService'
import { computeHoursOwed, type HoursOwed } from '@/lib/absence/replacement'
import { logger } from '@/lib/logger'

const fmtHours = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(2).replace('.', ',')} h`

interface HoursOwedWidgetProps {
  employerId: string
}

/**
 * Solde net des heures dues entre auxiliaires suite aux remplacements
 * (cumulé, indépendant de la période ; arrêts maladie justifiés exclus).
 */
export function HoursOwedWidget({ employerId }: HoursOwedWidgetProps) {
  const [owed, setOwed] = useState<HoursOwed[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())

  useEffect(() => {
    let cancelled = false
    Promise.all([
      getReplacementLinks(employerId),
      getAbsencesForEmployer(employerId),
      getContractsForEmployer(employerId),
    ])
      .then(([links, absences, contracts]) => {
        if (cancelled) return
        setOwed(computeHoursOwed(links, absences))
        setNames(new Map(contracts.flatMap((c) =>
          c.employee && c.employeeId ? [[c.employeeId, `${c.employee.firstName} ${c.employee.lastName}`.trim()] as const] : []
        )))
      })
      .catch((err) => logger.error('Erreur chargement heures dues:', err))
    return () => { cancelled = true }
  }, [employerId])

  if (owed.length === 0) return null

  const nameOf = (id: string) => names.get(id) ?? 'Auxiliaire'

  return (
    <Box bg="bg.surface" borderRadius="12px" borderWidth="1px" borderColor="border.default" p={6} boxShadow="sm">
      <Text fontSize="lg" fontWeight="semibold" color="text.default" mb={1}>
        Heures dues entre auxiliaires
      </Text>
      <Text fontSize="sm" color="text.muted" mb={4}>
        Solde net des remplacements (arrêts maladie justifiés exclus)
      </Text>
      <Stack gap={2}>
        {owed.map((o) => (
          <Text key={`${o.debtorEmployeeId}-${o.creditorEmployeeId}`} fontSize="sm">
            {nameOf(o.debtorEmployeeId)} doit <strong>{fmtHours(o.hours)}</strong> à {nameOf(o.creditorEmployeeId)}
          </Text>
        ))}
      </Stack>
    </Box>
  )
}
