import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/helpers'
import { AddCaregiverModal } from './AddCaregiverModal'

const mockSearch = vi.fn()
const mockIsLinked = vi.fn()

vi.mock('@/services/caregiverService', () => ({
  searchCaregiverByEmail: (...args: unknown[]) => mockSearch(...args),
  isCaregiverLinked: (...args: unknown[]) => mockIsLinked(...args),
  inviteCaregiverByEmail: vi.fn(),
  addCaregiverToEmployer: vi.fn(),
}))

describe('AddCaregiverModal — recherche par email', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSearch.mockResolvedValue({ profileId: 'cg-1', firstName: 'Carl', lastName: 'Aidant', email: 'carl@test.fr' })
  })

  it("signale un aidant déjà dans l'équipe au lieu de proposer l'ajout", async () => {
    mockIsLinked.mockResolvedValue(true)
    renderWithProviders(<AddCaregiverModal isOpen onClose={vi.fn()} employerId="emp-1" onSuccess={vi.fn()} />)

    await userEvent.type(screen.getByLabelText('Rechercher un aidant par email'), 'carl@test.fr')
    await userEvent.click(screen.getByRole('button', { name: 'Rechercher' }))

    await waitFor(() => expect(screen.getByText('Carl Aidant fait déjà partie de votre équipe.')).toBeInTheDocument())
    expect(mockIsLinked).toHaveBeenCalledWith('emp-1', 'cg-1')
  })
})
