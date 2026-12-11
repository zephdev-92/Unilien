import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/helpers'
import type { Absence, Shift } from '@/types'

vi.mock('@/services/shiftService', () => ({ getShifts: vi.fn() }))
vi.mock('@/services/contractService', () => ({ getContractsForEmployer: vi.fn() }))
vi.mock('@/services/absenceService', () => ({ getAbsencesForEmployer: vi.fn() }))
vi.mock('@/services/replacementService', () => ({
  createReplacementShifts: vi.fn(),
  getReplacementLinks: vi.fn(),
}))

import { getShifts } from '@/services/shiftService'
import { getContractsForEmployer, type ContractWithEmployee } from '@/services/contractService'
import { getAbsencesForEmployer } from '@/services/absenceService'
import { createReplacementShifts, getReplacementLinks } from '@/services/replacementService'
import { AbsenceReplacementSection } from './AbsenceReplacementSection'

const absence: Absence = {
  id: 'abs-1',
  employeeId: 'emp-a',
  absenceType: 'vacation',
  startDate: new Date(2026, 11, 15),
  endDate: new Date(2026, 11, 16),
  status: 'approved',
  createdAt: new Date(),
}

const cancelled: Shift = {
  id: 's1',
  contractId: 'c-a',
  employeeId: 'emp-a',
  date: new Date(2026, 11, 15),
  startTime: '09:00',
  endTime: '13:00',
  breakDuration: 0,
  tasks: [],
  shiftType: 'effective',
  isRequalified: false,
  status: 'cancelled',
  computedPay: { basePay: 0, sundayMajoration: 0, holidayMajoration: 0, nightMajoration: 0, overtimeMajoration: 0, presenceResponsiblePay: 0, nightPresenceAllowance: 0, totalPay: 0 },
  validatedByEmployer: false,
  validatedByEmployee: false,
  createdAt: new Date(),
  updatedAt: new Date(),
}

const contract = (id: string, employeeId: string, firstName: string) => ({
  id, employerId: 'employer-1', employeeId, contractCategory: 'employment', contractType: 'CDI',
  startDate: new Date(2026, 0, 1), weeklyHours: 20, hourlyRate: 15, pasRate: 0, status: 'active',
  createdAt: new Date(), updatedAt: new Date(), employee: { firstName, lastName: 'Test' },
}) as ContractWithEmployee

describe('AbsenceReplacementSection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getShifts).mockResolvedValue([cancelled])
    vi.mocked(getContractsForEmployer).mockResolvedValue([contract('c-a', 'emp-a', 'Alice'), contract('c-b', 'emp-b', 'Bruno')])
    vi.mocked(getAbsencesForEmployer).mockResolvedValue([])
    vi.mocked(getReplacementLinks).mockResolvedValue([
      { replacedEmployeeId: 'emp-a', replacementEmployeeId: 'emp-b', date: '2026-12-15', startTime: '08:00', endTime: '15:00', breakDuration: 0, shiftType: 'effective' },
    ])
    vi.mocked(createReplacementShifts).mockResolvedValue({ created: 1, failed: 0 })
  })

  it('affiche les heures à couvrir et les heures dues', async () => {
    renderWithProviders(<AbsenceReplacementSection absence={absence} employerId="employer-1" />)
    expect(await screen.findByText(/À couvrir/)).toBeInTheDocument()
    expect(screen.getByText(/Alice Test doit/)).toHaveTextContent('Alice Test doit 7 h à Bruno Test')
  })

  it('arrêt maladie justifié : aucune heure due', async () => {
    const sick: Absence = { ...absence, absenceType: 'sick', justificationUrl: 'arret.pdf' }
    vi.mocked(getAbsencesForEmployer).mockResolvedValue([sick])
    renderWithProviders(<AbsenceReplacementSection absence={sick} employerId="employer-1" />)
    expect(await screen.findByText(/Arrêt maladie justifié/)).toBeInTheDocument()
    expect(screen.queryByText(/Alice Test doit/)).not.toBeInTheDocument()
  })

  it('crée le remplacement pour le remplaçant choisi', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AbsenceReplacementSection absence={absence} employerId="employer-1" />)
    await user.selectOptions(await screen.findByLabelText('Remplaçant pour toutes les interventions'), 'c-b')
    await user.click(screen.getByRole('button', { name: /Créer 1 intervention de remplacement/ }))
    await waitFor(() => expect(createReplacementShifts).toHaveBeenCalledWith([{ shift: cancelled, contractId: 'c-b' }]))
  })
})
