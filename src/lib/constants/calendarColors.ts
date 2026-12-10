/** Couleurs proposées pour distinguer les auxiliaires sur le calendrier (palettes Chakra). */
export const CALENDAR_COLORS = [
  { value: 'blue', label: 'Bleu' },
  { value: 'teal', label: 'Sarcelle' },
  { value: 'green', label: 'Vert' },
  { value: 'purple', label: 'Violet' },
  { value: 'pink', label: 'Rose' },
  { value: 'orange', label: 'Orange' },
  { value: 'cyan', label: 'Cyan' },
  { value: 'yellow', label: 'Jaune' },
] as const

export type CalendarColor = (typeof CALENDAR_COLORS)[number]['value']
