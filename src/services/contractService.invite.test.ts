import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createEmployeeAccount, sendEmployeeInvitation } from './contractService'

const mockGetSession = vi.fn()
const mockInvoke = vi.fn()

vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    auth: { getSession: () => mockGetSession() },
    functions: { invoke: (...args: unknown[]) => mockInvoke(...args) },
  },
}))

vi.mock('@/services/notificationService', () => ({}))

describe('invitation auxiliaire (Edge Function invite-employee)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetSession.mockResolvedValue({ data: { session: { access_token: 'tok' } } })
  })

  it('crée un auxiliaire sans invitation (téléphone seul)', async () => {
    mockInvoke.mockResolvedValue({ data: { success: true, userId: 'u-1', invited: false }, error: null })

    const result = await createEmployeeAccount({
      employerId: 'emp-1',
      firstName: 'Alice',
      lastName: 'Auxi',
      phone: '0612345678',
      sendInvite: false,
    })

    expect(result).toEqual({ userId: 'u-1', invited: false })
    expect(mockInvoke).toHaveBeenCalledWith('invite-employee', {
      body: {
        action: 'create',
        employerId: 'emp-1',
        firstName: 'Alice',
        lastName: 'Auxi',
        phone: '0612345678',
        sendInvite: false,
      },
      headers: { Authorization: 'Bearer tok' },
    })
  })

  it("remonte le message d'erreur de la fonction", async () => {
    // Forme réelle supabase-js sur un 409 : data null, corps dans error.context
    mockInvoke.mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        context: new Response(JSON.stringify({ error: 'Un compte existe deja avec cette adresse email.' }), { status: 409 }),
      }),
    })

    await expect(
      createEmployeeAccount({ employerId: 'emp-1', firstName: 'A', lastName: 'B', email: 'a@b.fr', sendInvite: true }),
    ).rejects.toThrow('Un compte existe deja avec cette adresse email.')
  })

  it("refuse sans session", async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } })
    await expect(
      sendEmployeeInvitation({ employerId: 'emp-1', employeeId: 'u-1', delivery: 'email' }),
    ).rejects.toThrow('Session expirée')
    expect(mockInvoke).not.toHaveBeenCalled()
  })

  it("renvoie le lien d'invitation à partager", async () => {
    mockInvoke.mockResolvedValue({ data: { success: true, link: 'https://x/verify?token=t' }, error: null })

    const result = await sendEmployeeInvitation({
      employerId: 'emp-1',
      employeeId: 'u-1',
      delivery: 'link',
      email: 'alice@test.fr',
    })

    expect(result).toEqual({ link: 'https://x/verify?token=t' })
    expect(mockInvoke.mock.calls[0][1].body).toEqual({
      action: 'invite',
      employerId: 'emp-1',
      employeeId: 'u-1',
      delivery: 'link',
      email: 'alice@test.fr',
    })
  })
})
