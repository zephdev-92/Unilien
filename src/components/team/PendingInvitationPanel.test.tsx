import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/helpers'
import { PendingInvitationPanel } from './PendingInvitationPanel'

const mockSendInvitation = vi.fn()

vi.mock('@/services/auxiliaryService', () => ({
  sendEmployeeInvitation: (...args: unknown[]) => mockSendInvitation(...args),
}))

describe('PendingInvitationPanel', () => {
  beforeEach(() => vi.clearAllMocks())

  it("désactive l'invitation tant qu'il n'y a pas d'email", () => {
    renderWithProviders(<PendingInvitationPanel employerId="emp-1" employeeId="u-1" onInvited={vi.fn()} />)

    expect(screen.getByRole('button', { name: /envoyer par email/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /copier le lien/i })).toBeDisabled()
  })

  it("envoie l'invitation par email avec l'email saisi", async () => {
    mockSendInvitation.mockResolvedValue({})
    const onInvited = vi.fn()
    renderWithProviders(<PendingInvitationPanel employerId="emp-1" employeeId="u-1" onInvited={onInvited} />)

    fireEvent.change(screen.getByLabelText(/email du salarié/i), { target: { value: 'alice@test.fr' } })
    fireEvent.click(screen.getByRole('button', { name: /envoyer par email/i }))

    await waitFor(() => expect(onInvited).toHaveBeenCalled())
    expect(mockSendInvitation).toHaveBeenCalledWith({
      employerId: 'emp-1',
      employeeId: 'u-1',
      delivery: 'email',
      email: 'alice@test.fr',
    })
  })

  it('affiche le lien à partager', async () => {
    mockSendInvitation.mockResolvedValue({ link: 'https://x/verify?token=t' })
    renderWithProviders(
      <PendingInvitationPanel employerId="emp-1" employeeId="u-1" email="alice@test.fr" onInvited={vi.fn()} />,
    )

    fireEvent.click(screen.getByRole('button', { name: /copier le lien/i }))

    expect(await screen.findByDisplayValue('https://x/verify?token=t')).toBeInTheDocument()
  })

  it("corrige l'email sans envoyer d'invitation", async () => {
    mockSendInvitation.mockResolvedValue({})
    const onInvited = vi.fn()
    renderWithProviders(
      <PendingInvitationPanel employerId="emp-1" employeeId="u-1" email="alcie@test.fr" onInvited={onInvited} />,
    )
    expect(screen.queryByRole('button', { name: /sans inviter/i })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/email du salarié/i), { target: { value: 'alice@test.fr' } })
    fireEvent.click(screen.getByRole('button', { name: /sans inviter/i }))

    await waitFor(() => expect(onInvited).toHaveBeenCalled())
    expect(mockSendInvitation).toHaveBeenCalledWith({
      employerId: 'emp-1',
      employeeId: 'u-1',
      delivery: 'none',
      email: 'alice@test.fr',
    })
  })

  it("affiche l'erreur renvoyée", async () => {
    mockSendInvitation.mockRejectedValue(new Error('Ce salarié a déjà activé son compte.'))
    renderWithProviders(
      <PendingInvitationPanel employerId="emp-1" employeeId="u-1" email="alice@test.fr" onInvited={vi.fn()} />,
    )

    fireEvent.click(screen.getByRole('button', { name: /envoyer par email/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent('déjà activé')
  })
})
