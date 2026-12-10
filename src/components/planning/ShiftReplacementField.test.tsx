import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/helpers'
import type { Shift } from '@/types'

vi.mock('@/services/shiftService', () => ({ getShifts: vi.fn() }))
vi.mock('@/services/contractService', () => ({ getContractsForEmployer: vi.fn() }))
vi.mock('@/services/absenceService', () => ({ getAbsencesForEmployer: vi.fn() }))

import { getShifts } from '@/services/shiftService'
import { getContractsForEmployer, type ContractWithEmployee } from '@/services/contractService'
import { getAbsencesForEmployer } from '@/services/absenceService'
import { ShiftReplacementField } from './ShiftReplacementField'

const shift = {
  id: 's1', contractId: 'c-a', employeeId: 'emp-a', date: new Date(2026, 11, 15),
  startTime: '09:00', endTime: '13:00', breakDuration: 0, tasks: [], shiftType: 'effective',
  isRequalified: false, status: 'absent', validatedByEmployer: false, validatedByEmployee: false,
  createdAt: new Date(), updatedAt: new Date(),
} as unknown as Shift

const contract = (id: string, employeeId: string, firstName: string) => ({
  id, employerId: 'employer-1', employeeId, contractCategory: 'employment', contractType: 'CDI',
  startDate: new Date(2026, 0, 1), weeklyHours: 20, hourlyRate: 15, pasRate: 0, status: 'active',
  createdAt: new Date(), updatedAt: new Date(), employee: { firstName, lastName: 'Test' },
}) as ContractWithEmployee

describe('ShiftReplacementField', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getShifts).mockResolvedValue([shift])
    vi.mocked(getContractsForEmployer).mockResolvedValue([contract('c-a', 'emp-a', 'Alice'), contract('c-b', 'emp-b', 'Bruno')])
    vi.mocked(getAbsencesForEmployer).mockResolvedValue([])
  })

  it("propose les autres auxis et remonte le choix", async () => {
    const onChange = vi.fn()
    renderWithProviders(
      <ShiftReplacementField shift={shift} employerId="employer-1" value={null} onChange={onChange} onBlockedChange={vi.fn()} />
    )
    const select = await screen.findByLabelText('Remplaçant')
    expect(screen.queryByRole('option', { name: 'Alice Test' })).not.toBeInTheDocument()
    await userEvent.setup().selectOptions(select, 'c-b')
    expect(onChange).toHaveBeenCalledWith('c-b')
  })

  it('affiche les heures dues pour le remplaçant choisi', async () => {
    renderWithProviders(
      <ShiftReplacementField shift={shift} employerId="employer-1" value="c-b" onChange={vi.fn()} onBlockedChange={vi.fn()} />
    )
    expect(await screen.findByText(/Alice Test devra 4 h à Bruno Test/)).toBeInTheDocument()
    expect(screen.getByText('Conforme')).toBeInTheDocument()
  })
})
