import { describe, it, expect } from 'vitest'
import { newEmployeeSchema } from './contractSchemas'

const base = { firstName: 'Alice', lastName: 'Auxi', email: '', phone: '', sendInvite: true }

describe('newEmployeeSchema', () => {
  it('exige au moins un email ou un téléphone', () => {
    const result = newEmployeeSchema.safeParse(base)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0].message).toBe('Renseignez au moins un email ou un téléphone')
  })

  it('accepte le téléphone seul et retire les espaces', () => {
    const result = newEmployeeSchema.parse({ ...base, phone: '06 12 34 56 78' })
    expect(result.phone).toBe('0612345678')
  })

  it("accepte l'email seul", () => {
    expect(newEmployeeSchema.safeParse({ ...base, email: 'alice@test.fr' }).success).toBe(true)
  })

  it('rejette un téléphone ou un email invalide', () => {
    expect(newEmployeeSchema.safeParse({ ...base, phone: '12345' }).success).toBe(false)
    expect(newEmployeeSchema.safeParse({ ...base, email: 'pas-un-email' }).success).toBe(false)
  })

  it('exige prénom et nom', () => {
    expect(newEmployeeSchema.safeParse({ ...base, firstName: ' ', phone: '0612345678' }).success).toBe(false)
  })
})
