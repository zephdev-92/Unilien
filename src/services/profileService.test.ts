import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  updateProfile,
  validateAvatarFile,
  uploadAvatar,
  deleteAvatar,
  getEmployer,
  upsertEmployer,
  getEmployee,
  upsertEmployee,
  getProfileById,
  createFallbackProfile,
} from './profileService'

// Mock du client Supabase
const mockUpdate = vi.fn()
const mockUpload = vi.fn()
const mockRemove = vi.fn()
const mockList = vi.fn()
const mockGetPublicUrl = vi.fn()
const mockSelect = vi.fn()
const mockUpsert = vi.fn()
const mockInsert = vi.fn()
const mockEq = vi.fn()
const mockMaybeSingle = vi.fn()
const mockRpc = vi.fn()

vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    from: vi.fn(() => ({
      update: mockUpdate,
      select: mockSelect,
      upsert: mockUpsert,
      insert: mockInsert,
    })),
    rpc: (...args: unknown[]) => mockRpc(...args),
    storage: {
      from: vi.fn(() => ({
        upload: mockUpload,
        remove: mockRemove,
        list: mockList,
        getPublicUrl: mockGetPublicUrl,
      })),
    },
  },
}))

vi.mock('@/lib/mappers', () => ({
  mapProfileFromDb: vi.fn((data: Record<string, unknown>, email?: string) => ({
    id: data.id,
    role: data.role,
    firstName: data.first_name,
    lastName: data.last_name,
    email: email ?? data.email ?? '',
    phone: data.phone ?? undefined,
    avatarUrl: data.avatar_url ?? undefined,
    accessibilitySettings: data.accessibility_settings ?? {},
    createdAt: new Date(data.created_at as string),
    updatedAt: new Date(data.updated_at as string),
  })),
  createDefaultProfile: vi.fn(),
}))

vi.mock('@/lib/supabase/avatars', () => ({
  resolveAvatarUrl: vi.fn((value: string | null | undefined) => {
    if (!value) return undefined
    if (value.startsWith('http')) return value
    return `https://api.unilien.app/storage/v1/object/public/avatars/${value}`
  }),
}))

describe('profileService', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    // Configuration par défaut
    mockUpdate.mockReturnValue({ eq: mockEq })
    mockEq.mockResolvedValue({ error: null })
    mockSelect.mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: mockMaybeSingle }) })
    mockUpsert.mockResolvedValue({ error: null })
    mockRpc.mockResolvedValue({ data: null, error: null })
  })

  describe('updateProfile', () => {
    it('devrait mettre à jour le profil avec succès', async () => {
      mockEq.mockResolvedValue({ error: null })

      await expect(
        updateProfile('profile-123', {
          firstName: 'Jean',
          lastName: 'Dupont',
          phone: '0612345678',
        })
      ).resolves.not.toThrow()
    })

    it('devrait gérer les mises à jour partielles', async () => {
      mockEq.mockResolvedValue({ error: null })

      await expect(
        updateProfile('profile-123', { firstName: 'Marie' })
      ).resolves.not.toThrow()
    })

    it('devrait lancer une erreur si la mise à jour échoue', async () => {
      mockEq.mockResolvedValue({
        error: { message: 'Update failed' },
      })

      await expect(
        updateProfile('profile-123', { firstName: 'Jean' })
      ).rejects.toThrow('Update failed')
    })

    it('devrait accepter un téléphone null', async () => {
      mockEq.mockResolvedValue({ error: null })

      await expect(
        updateProfile('profile-123', { phone: undefined })
      ).resolves.not.toThrow()
    })
  })

  describe('validateAvatarFile', () => {
    it('devrait accepter un fichier JPEG valide', () => {
      const file = new File(['content'], 'avatar.jpg', { type: 'image/jpeg' })
      Object.defineProperty(file, 'size', { value: 500 * 1024 }) // 500KB

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(true)
      expect(result.error).toBeUndefined()
    })

    it('devrait accepter un fichier PNG valide', () => {
      const file = new File(['content'], 'avatar.png', { type: 'image/png' })
      Object.defineProperty(file, 'size', { value: 1 * 1024 * 1024 }) // 1MB

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(true)
    })

    it('devrait accepter un fichier GIF valide', () => {
      const file = new File(['content'], 'avatar.gif', { type: 'image/gif' })
      Object.defineProperty(file, 'size', { value: 100 * 1024 })

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(true)
    })

    it('devrait accepter un fichier WebP valide', () => {
      const file = new File(['content'], 'avatar.webp', { type: 'image/webp' })
      Object.defineProperty(file, 'size', { value: 100 * 1024 })

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(true)
    })

    it('devrait rejeter un format non supporté', () => {
      const file = new File(['content'], 'document.pdf', {
        type: 'application/pdf',
      })

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(false)
      expect(result.error).toContain('Format non supporté')
    })

    it('devrait rejeter un fichier SVG', () => {
      const file = new File(['<svg></svg>'], 'avatar.svg', {
        type: 'image/svg+xml',
      })

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(false)
    })

    it('devrait rejeter un fichier trop volumineux (> 2MB)', () => {
      const file = new File(['content'], 'big-avatar.jpg', {
        type: 'image/jpeg',
      })
      Object.defineProperty(file, 'size', { value: 3 * 1024 * 1024 }) // 3MB

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(false)
      expect(result.error).toContain('trop volumineux')
      expect(result.error).toContain('2 Mo')
    })

    it('devrait accepter un fichier exactement à 2MB', () => {
      const file = new File(['content'], 'avatar.jpg', { type: 'image/jpeg' })
      Object.defineProperty(file, 'size', { value: 2 * 1024 * 1024 }) // Exactement 2MB

      const result = validateAvatarFile(file)

      expect(result.valid).toBe(true)
    })
  })

  describe('uploadAvatar', () => {
    it('stocke le path (pas l\'URL) en DB et retourne une URL résolue', async () => {
      const file = new File(['content'], 'avatar.jpg', { type: 'image/jpeg' })
      Object.defineProperty(file, 'size', { value: 500 * 1024 })

      mockList.mockResolvedValue({ data: [], error: null })
      mockUpload.mockResolvedValue({ error: null })
      mockEq.mockResolvedValue({ error: null })

      const result = await uploadAvatar('profile-123', file)

      // Le payload envoyé à .update() doit contenir un PATH, pas une URL complète
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          avatar_url: expect.stringMatching(/^profile-123\/\d+\.jpg$/),
        })
      )
      // L'URL retournée au caller est résolue (préfixe self-host)
      expect(result.url).toMatch(/^https:\/\/api\.unilien\.app\/.+profile-123\/\d+\.jpg$/)
      expect(mockUpload).toHaveBeenCalled()
      // getPublicUrl n'est plus appelé dans uploadAvatar (on passe par le helper)
      expect(mockGetPublicUrl).not.toHaveBeenCalled()
    })

    it('devrait lancer une erreur pour un fichier invalide', async () => {
      const file = new File(['content'], 'document.pdf', {
        type: 'application/pdf',
      })

      await expect(uploadAvatar('profile-123', file)).rejects.toThrow(
        'Format non supporté'
      )
    })

    it('devrait supprimer les anciens avatars avant upload', async () => {
      const file = new File(['content'], 'avatar.jpg', { type: 'image/jpeg' })
      Object.defineProperty(file, 'size', { value: 500 * 1024 })

      mockList.mockResolvedValue({
        data: [{ name: 'old-avatar.jpg' }],
        error: null,
      })
      mockRemove.mockResolvedValue({ error: null })
      mockUpload.mockResolvedValue({ error: null })
      mockEq.mockResolvedValue({ error: null })

      await uploadAvatar('profile-123', file)

      expect(mockRemove).toHaveBeenCalled()
    })

    it('devrait lancer une erreur si l\'upload échoue', async () => {
      const file = new File(['content'], 'avatar.jpg', { type: 'image/jpeg' })
      Object.defineProperty(file, 'size', { value: 500 * 1024 })

      mockList.mockResolvedValue({ data: [], error: null })
      mockUpload.mockResolvedValue({ error: { message: 'Upload failed' } })

      await expect(uploadAvatar('profile-123', file)).rejects.toThrow(
        'Erreur lors de l\'upload'
      )
    })
  })

  describe('deleteAvatar', () => {
    it('devrait supprimer l\'avatar avec succès', async () => {
      mockList.mockResolvedValue({
        data: [{ name: 'avatar.jpg' }],
        error: null,
      })
      mockRemove.mockResolvedValue({ error: null })
      mockEq.mockResolvedValue({ error: null })

      await expect(deleteAvatar('profile-123')).resolves.not.toThrow()
    })

    it('devrait lancer une erreur si la mise à jour du profil échoue', async () => {
      mockList.mockResolvedValue({ data: [], error: null })
      mockEq.mockResolvedValue({ error: { message: 'Update failed' } })

      await expect(deleteAvatar('profile-123')).rejects.toThrow(
        'Erreur lors de la suppression'
      )
    })

    it('devrait continuer même si la suppression du storage échoue', async () => {
      mockList.mockRejectedValue(new Error('Storage error'))
      mockEq.mockResolvedValue({ error: null })

      await expect(deleteAvatar('profile-123')).resolves.not.toThrow()
    })
  })

  describe('getEmployer', () => {
    it('devrait récupérer les données employeur', async () => {
      const mockEmployerData = {
        profile_id: 'profile-123',
        address: { street: '1 rue Test', city: 'Paris', postalCode: '75001', country: 'France' },
        handicap_type: 'moteur',
        handicap_name: 'Tétraplégie',
        specific_needs: 'Aide quotidienne',
        cesu_number: '12345',
        pch_beneficiary: true,
        pch_monthly_amount: 1500,
        pch_allocations: null,
        pch_monthly_hours: null,
        emergency_contacts: [{ name: 'Contact 1', phone: '0612345678', relationship: 'Famille' }],
      }
      mockMaybeSingle.mockResolvedValue({ data: mockEmployerData, error: null })

      const result = await getEmployer('profile-123')

      expect(result).not.toBeNull()
      expect(result?.profileId).toBe('profile-123')
      expect(result?.handicapType).toBe('moteur')
      expect(result?.pchBeneficiary).toBe(true)
      expect(result?.emergencyContacts).toHaveLength(1)
    })

    it('devrait mapper pch_allocations et pch_monthly_hours', async () => {
      const mockEmployerData = {
        profile_id: 'profile-123',
        address: {},
        handicap_type: null,
        handicap_name: null,
        specific_needs: null,
        cesu_number: null,
        pch_beneficiary: true,
        pch_monthly_amount: 1500,
        pch_allocations: [
          { type: 'emploiDirect', hours: 50 },
          { type: 'aidantFamilial', hours: 10 },
          { type: 'inconnu', hours: 5 },
        ],
        pch_monthly_hours: 60,
        emergency_contacts: [],
      }
      mockMaybeSingle.mockResolvedValue({ data: mockEmployerData, error: null })

      const result = await getEmployer('profile-123')

      // le type inconnu est écarté
      expect(result?.pchAllocations).toEqual([
        { type: 'emploiDirect', hours: 50 },
        { type: 'aidantFamilial', hours: 10 },
      ])
      expect(result?.pchMonthlyHours).toBe(60)
    })

    it('devrait retourner aucune allocation et pchMonthlyHours undefined si absents', async () => {
      const mockEmployerData = {
        profile_id: 'profile-123',
        address: {},
        handicap_type: null,
        handicap_name: null,
        specific_needs: null,
        cesu_number: null,
        pch_beneficiary: false,
        pch_monthly_amount: null,
        pch_allocations: null,
        pch_monthly_hours: null,
        emergency_contacts: null,
      }
      mockMaybeSingle.mockResolvedValue({ data: mockEmployerData, error: null })

      const result = await getEmployer('profile-123')

      expect(result?.pchAllocations).toEqual([])
      expect(result?.pchMonthlyHours).toBeUndefined()
    })

    it('devrait retourner null si l\'employeur n\'existe pas', async () => {
      mockMaybeSingle.mockResolvedValue({ data: null, error: null })

      const result = await getEmployer('profile-123')

      expect(result).toBeNull()
    })

    it('devrait retourner null en cas d\'erreur', async () => {
      mockMaybeSingle.mockResolvedValue({
        data: null,
        error: { message: 'Database error' },
      })

      const result = await getEmployer('profile-123')

      expect(result).toBeNull()
    })

    it('devrait gérer les champs optionnels manquants', async () => {
      const mockEmployerData = {
        profile_id: 'profile-123',
        address: {},
        handicap_type: null,
        handicap_name: null,
        specific_needs: null,
        cesu_number: null,
        pch_beneficiary: false,
        pch_monthly_amount: null,
        pch_allocations: null,
        pch_monthly_hours: null,
        emergency_contacts: null,
      }
      mockMaybeSingle.mockResolvedValue({ data: mockEmployerData, error: null })

      const result = await getEmployer('profile-123')

      expect(result?.handicapType).toBeUndefined()
      expect(result?.cesuNumber).toBeUndefined()
      expect(result?.pchMonthlyAmount).toBeUndefined()
      expect(result?.emergencyContacts).toEqual([])
    })
  })

  describe('upsertEmployer', () => {
    it('devrait créer/mettre à jour les données employeur', async () => {
      mockUpsert.mockResolvedValue({ error: null })

      await expect(
        upsertEmployer('profile-123', {
          address: { street: '1 rue Test', city: 'Paris', postalCode: '75001', country: 'France' },
          handicapType: 'moteur',
          pchBeneficiary: true,
        })
      ).resolves.not.toThrow()
    })

    it('devrait inclure pch_allocations et le total pch_monthly_hours dans le payload', async () => {
      mockUpsert.mockResolvedValue({ error: null })

      await upsertEmployer('profile-123', {
        pchBeneficiary: true,
        pchAllocations: [
          { type: 'emploiDirect', hours: 50 },
          { type: 'mandataire', hours: 10 },
        ],
      })

      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          pch_allocations: [
            { type: 'emploiDirect', hours: 50 },
            { type: 'mandataire', hours: 10 },
          ],
          pch_monthly_hours: 60,
        }),
        expect.anything()
      )
    })

    it('devrait envoyer une liste vide si aucun dispositif', async () => {
      mockUpsert.mockResolvedValue({ error: null })

      await upsertEmployer('profile-123', { pchBeneficiary: false })

      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          pch_allocations: [],
          pch_monthly_hours: null,
        }),
        expect.anything()
      )
    })

    it('devrait lancer une erreur si l\'upsert échoue', async () => {
      mockUpsert.mockResolvedValue({ error: { message: 'Upsert failed' } })

      await expect(
        upsertEmployer('profile-123', { pchBeneficiary: true })
      ).rejects.toThrow('Upsert failed')
    })

    it('devrait utiliser les valeurs par défaut', async () => {
      mockUpsert.mockResolvedValue({ error: null })

      await expect(upsertEmployer('profile-123', {})).resolves.not.toThrow()
    })
  })

  describe('getEmployee', () => {
    it('devrait récupérer les données employé', async () => {
      const mockEmployeeData = {
        profile_id: 'profile-123',
        qualifications: ['DEAVS', 'Premiers secours'],
        languages: ['Français', 'Anglais'],
        max_distance_km: 20,
        availability_template: {
          monday: [{ startTime: '09:00', endTime: '17:00' }],
        },
      }
      mockMaybeSingle.mockResolvedValue({ data: mockEmployeeData, error: null })

      const result = await getEmployee('profile-123')

      expect(result).not.toBeNull()
      expect(result?.profileId).toBe('profile-123')
      expect(result?.qualifications).toContain('DEAVS')
      expect(result?.languages).toContain('Français')
      expect(result?.maxDistanceKm).toBe(20)
    })

    it('devrait retourner null si l\'employé n\'existe pas', async () => {
      mockMaybeSingle.mockResolvedValue({ data: null, error: null })

      const result = await getEmployee('profile-123')

      expect(result).toBeNull()
    })

    it('devrait gérer les tableaux vides', async () => {
      const mockEmployeeData = {
        profile_id: 'profile-123',
        qualifications: null,
        languages: null,
        max_distance_km: null,
        availability_template: {},
      }
      mockMaybeSingle.mockResolvedValue({ data: mockEmployeeData, error: null })

      const result = await getEmployee('profile-123')

      expect(result?.qualifications).toEqual([])
      expect(result?.languages).toEqual([])
      expect(result?.maxDistanceKm).toBeUndefined()
    })
  })

  describe('upsertEmployee', () => {
    it('devrait créer/mettre à jour les données employé', async () => {
      mockUpsert.mockResolvedValue({ error: null })

      await expect(
        upsertEmployee('profile-123', {
          qualifications: ['DEAVS'],
          languages: ['Français'],
          maxDistanceKm: 15,
        })
      ).resolves.not.toThrow()
    })

    it('devrait lancer une erreur si l\'upsert échoue', async () => {
      mockUpsert.mockResolvedValue({ error: { message: 'Upsert failed' } })

      await expect(
        upsertEmployee('profile-123', { qualifications: ['Test'] })
      ).rejects.toThrow('Upsert failed')
    })
  })

  // ─── getProfileById ────────────────────────────────────────────────────────
  describe('getProfileById', () => {
    const mockProfileRow = {
      id: 'user-1',
      role: 'employee',
      first_name: 'Jean',
      last_name: 'Dupont',
      email: 'jean@example.com',
      phone: null,
      avatar_url: null,
      accessibility_settings: {},
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    }

    it('retourne le profil mappé si trouvé', async () => {
      mockSelect.mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: mockProfileRow, error: null }),
        }),
      })

      const result = await getProfileById('user-1', 'override@example.com')

      expect(result).not.toBeNull()
      expect(result?.id).toBe('user-1')
      expect(result?.email).toBe('override@example.com')
    })

    it('retourne null si le profil n\'existe pas', async () => {
      mockSelect.mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      })

      const result = await getProfileById('user-inconnu')

      expect(result).toBeNull()
    })

    it('retourne null et log en cas d\'erreur DB', async () => {
      mockSelect.mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: null,
            error: { message: 'DB error' },
          }),
        }),
      })

      const result = await getProfileById('user-1')

      expect(result).toBeNull()
    })
  })

  // ─── createFallbackProfile ─────────────────────────────────────────────────
  describe('createFallbackProfile', () => {
    it('retourne true si l\'insertion réussit', async () => {
      mockInsert.mockResolvedValue({ error: null })

      const result = await createFallbackProfile({
        id: 'user-1',
        role: 'employee',
        firstName: 'Jean',
        lastName: 'Dupont',
        email: 'jean@example.com',
      })

      expect(result).toBe(true)
      expect(mockInsert).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'user-1', role: 'employee' })
      )
    })

    it('retourne false si l\'insertion échoue', async () => {
      mockInsert.mockResolvedValue({ error: { message: 'Insert failed' } })

      const result = await createFallbackProfile({
        id: 'user-1',
        role: 'employee',
        firstName: 'Jean',
        lastName: 'Dupont',
        email: null,
      })

      expect(result).toBe(false)
    })
  })
})
