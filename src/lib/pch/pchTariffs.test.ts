import { describe, it, expect } from 'vitest'
import {
  getPchElementRate,
  calcEnveloppePch,
  calcEnveloppePchTotale,
  totalPchHours,
  PCH_TARIFFS_2026,
  PCH_TYPE_LABELS,
  type PchType,
} from './pchTariffs'

describe('pchTariffs', () => {
  describe('PCH_TARIFFS_2026', () => {
    it('définit 5 types de dispositif', () => {
      expect(Object.keys(PCH_TARIFFS_2026)).toHaveLength(5)
    })

    it('emploiDirect = 20,04 €/h (tarif au 01/11/2026)', () => {
      expect(PCH_TARIFFS_2026.emploiDirect).toBe(20.04)
    })

    it('mandataire = 22,04 €/h', () => {
      expect(PCH_TARIFFS_2026.mandataire).toBe(22.04)
    })

    it('prestataire = 25,00 €/h', () => {
      expect(PCH_TARIFFS_2026.prestataire).toBe(25.00)
    })

    it('aidantFamilial = 4,96 €/h', () => {
      expect(PCH_TARIFFS_2026.aidantFamilial).toBe(4.96)
    })

    it('aidantFamilialCessation = 7,43 €/h', () => {
      expect(PCH_TARIFFS_2026.aidantFamilialCessation).toBe(7.43)
    })
  })

  describe('PCH_TYPE_LABELS', () => {
    it('fournit un label pour chaque type', () => {
      const types: PchType[] = [
        'emploiDirect',
        'mandataire',
        'prestataire',
        'aidantFamilial',
        'aidantFamilialCessation',
      ]
      types.forEach((t) => {
        expect(PCH_TYPE_LABELS[t]).toBeDefined()
        expect(PCH_TYPE_LABELS[t].length).toBeGreaterThan(0)
      })
    })

    it('les labels incluent le tarif horaire', () => {
      expect(PCH_TYPE_LABELS.emploiDirect).toContain('20,04')
      expect(PCH_TYPE_LABELS.mandataire).toContain('22,04')
      expect(PCH_TYPE_LABELS.prestataire).toContain('25,00')
    })
  })

  describe('getPchElementRate', () => {
    it('retourne le tarif correct pour emploiDirect', () => {
      expect(getPchElementRate('emploiDirect')).toBe(20.04)
    })

    it('retourne le tarif correct pour mandataire', () => {
      expect(getPchElementRate('mandataire')).toBe(22.04)
    })

    it('retourne le tarif correct pour prestataire', () => {
      expect(getPchElementRate('prestataire')).toBe(25.00)
    })

    it('retourne le tarif correct pour aidantFamilial', () => {
      expect(getPchElementRate('aidantFamilial')).toBe(4.96)
    })

    it('retourne le tarif correct pour aidantFamilialCessation', () => {
      expect(getPchElementRate('aidantFamilialCessation')).toBe(7.43)
    })
  })

  describe('calcEnveloppePch', () => {
    it('calcule correctement l\'enveloppe pour emploiDirect (60h)', () => {
      // 60h × 20,04 = 1202,40
      expect(calcEnveloppePch(60, 'emploiDirect')).toBeCloseTo(1202.40, 2)
    })

    it('calcule correctement l\'enveloppe pour mandataire (40h)', () => {
      // 40h × 22,04 = 881,60
      expect(calcEnveloppePch(40, 'mandataire')).toBeCloseTo(881.60, 2)
    })

    it('retourne 0 pour 0 heures', () => {
      expect(calcEnveloppePch(0, 'emploiDirect')).toBe(0)
    })

    it('calcule l\'enveloppe pour aidantFamilial (100h)', () => {
      // 100h × 4,96 = 496
      expect(calcEnveloppePch(100, 'aidantFamilial')).toBeCloseTo(496, 2)
    })
  })

  describe('plusieurs dispositifs', () => {
    const allocations = [
      { type: 'emploiDirect' as const, hours: 500 },
      { type: 'aidantFamilial' as const, hours: 100 },
    ]

    it('additionne les heures', () => {
      expect(totalPchHours(allocations)).toBe(600)
      expect(totalPchHours([])).toBe(0)
    })

    it('additionne les enveloppes au tarif de chaque dispositif', () => {
      // 500h × 20,04 + 100h × 4,96 = 10 020 + 496 = 10 516
      expect(calcEnveloppePchTotale(allocations)).toBeCloseTo(10516, 2)
    })
  })
})
