const regimes: Record<string, string> = {
  very_low: 'Très faible',
  low: 'Faible',
  typical: 'Habituel',
  elevated: 'Élevé',
  exceptional: 'Exceptionnel',
}
export function regimeText(regime: string | null | undefined) {
  return (regime && regimes[regime]) || 'Indisponible'
}
