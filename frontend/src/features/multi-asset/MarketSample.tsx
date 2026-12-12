import { usePresentation } from '../../i18n/presentation'
import type { Matrix, Sample } from './marketAnalysis'

export function SamplePeriod({ sample }: { sample: Sample }) {
  const { t } = usePresentation()
  const { dateLabel } = usePresentation()
  return (
    <p className="analysis-note">
      {sample.sessions
        ? t('{count} séances communes · {start} – {end}', {
            count: sample.sessions,
            start: dateLabel(sample.effective_start),
            end: dateLabel(sample.effective_end),
          })
        : t('Aucun bloc de rendements commun disponible pour ces paramètres.')}
    </p>
  )
}

export function Correlation({ matrix }: { matrix: Matrix }) {
  const { numeric } = usePresentation()
  const symbols = Object.keys(matrix)
  return (
    <div className="table-scroll">
      <table className="desk-table">
        <thead>
          <tr>
            <th scope="col">Instrument</th>
            {symbols.map((symbol) => (
              <th scope="col" key={symbol}>
                {symbol}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {symbols.map((symbol) => (
            <tr key={symbol}>
              <th scope="row">{symbol}</th>
              {symbols.map((other) => (
                <td key={other}>{numeric(matrix[symbol][other])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
