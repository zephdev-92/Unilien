/**
 * Tarifs PCH (Prestation de Compensation du Handicap)
 * Référence : Art. L245-12 CASF — tarifs en vigueur au 01/11/2026
 * Source : CNSA, « Tarifs PCH au 1er novembre 2026 » (arrêté SMIC du 22 mai 2026 + arrêté du
 * 29 septembre 2026, extension de l'avenant n°11 du 22 mai 2026 à la convention IDCC 3239)
 * Indexés sur IDCC 3239 + SMIC
 */

export type PchType =
  | 'emploiDirect'
  | 'mandataire'
  | 'prestataire'
  | 'aidantFamilial'
  | 'aidantFamilialCessation'

/** Tarifs horaires PCH Élément 1 au 01/11/2026 (€/h) */
export const PCH_TARIFFS_2026: Record<PchType, number> = {
  emploiDirect:            20.04,
  mandataire:              22.04,
  prestataire:             25.00,
  aidantFamilial:           4.96,
  aidantFamilialCessation:  7.43,
}

/** Labels affichés dans l'interface */
export const PCH_TYPE_LABELS: Record<PchType, string> = {
  emploiDirect:            'Emploi direct — 20,04 €/h',
  mandataire:              'Mandataire — 22,04 €/h',
  prestataire:             'Prestataire — 25,00 €/h',
  aidantFamilial:          'Aidant familial — 4,96 €/h',
  aidantFamilialCessation: 'Aidant familial (cessation activité) — 7,43 €/h',
}

/** Retourne le tarif horaire PCH pour un type donné */
export function getPchElementRate(pchType: PchType): number {
  return PCH_TARIFFS_2026[pchType]
}

/** Calcule l'enveloppe PCH mensuelle (€) */
export function calcEnveloppePch(pchMonthlyHours: number, pchType: PchType): number {
  return pchMonthlyHours * getPchElementRate(pchType)
}

/** Heures allouÃ©es pour un dispositif (un plan PCH peut en combiner plusieurs) */
export interface PchAllocation {
  type: PchType
  hours: number
}

/** Total des heures allouÃ©es tous dispositifs confondus */
export function totalPchHours(allocations: PchAllocation[]): number {
  return allocations.reduce((sum, a) => sum + a.hours, 0)
}

/** Enveloppe PCH mensuelle (â¬) = somme des heures Ã tarif de chaque dispositif */
export function calcEnveloppePchTotale(allocations: PchAllocation[]): number {
  return allocations.reduce((sum, a) => sum + calcEnveloppePch(a.hours, a.type), 0)
}
