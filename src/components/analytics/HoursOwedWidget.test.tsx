import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/helpers'
import type { Absence } from '@/types'

vi.mock('@/services/contractService', () => ({ getContractsForEmployer: vi.fn() }))
vi.mock('@/services/absenceService', () => ({ getAbsencesForEmployer: vi.fn() }))
vi.mock('@/services/replacementService', () => ({ getReplacementLinks: vi.fn() }))

import { getContractsForEmployer, type ContractWithEmployee } from '@/services/contractService'
import { getAbsencesForEmployer } from '@/services/absenceService'
import { getReplacementLinks } from '@/services/replacementService'
import { HoursOwedWidget } from './HoursOwedWidget'

const contract = (id: string, employeeId: string, firstName: string) => ({
  id, employerId: 'employer-1', employeeId, contractCategory: 'employment', contractType: 'CDI',
  startDate: new Date(2026, 0, 1), weeklyHours: 20, hourlyRate: 15, pasRate: 0, status: 'active',
  createdAt: new Date(), updatedAt: new Date(), employee: { firstName, lastName: 'Test' },
}) as ContractWithEmployee

const link = { replacedEmployeeId: 'emp-a', replacementEmployeeId: 'emp-b', date: '2026-12-15', startTime: '08:00', endTime: '15:00', breakDuration: 0, shiftType: 'effective' as const }

describe('HoursOwedWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getContractsForEmployer).mockResolvedValue([contract('c-a', 'emp-a', 'Alice'), contract('c-b', 'emp-b', 'Bruno')])
    vi.mocked(getAbsencesForEmployer).mockResolvedValue([])
    vi.mocked(getReplacementLinks).mockResolvedValue([link])
  })

  it('affiche le solde net entre auxiliaires', async () => {
    renderWithProviders(<HoursOwedWidget employerId="employer-1" />)
    expect(await screen.findByText(/Alice Test doit/)).toHaveTextContent('Alice Test doit 7 h à Bruno Test')
  })

  it('arrêt maladie justifié : rien à afficher', async () => {
    const sick: Absence = {
      id: 'abs-1', employeeId: 'emp-a', absenceType: 'sick', status: 'approved', justificationUrl: 'arret.pdf',
      startDate: new Date(2026, 11, 14), endDate: new Date(2026, 11, 16), createdAt: new Date(),
    }
    vi.mocked(getAbsencesForEmployer).mockResolvedValue([sick])
    renderWithProviders(<HoursOwedWidget employerId="employer-1" />)
    await waitFor(() => expect(getReplacementLinks).toHaveBeenCalled())
    expect(screen.queryByText(/Heures dues/)).not.toBeInTheDocument()
  })
})
