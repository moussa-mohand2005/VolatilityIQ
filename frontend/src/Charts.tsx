import Plotly from 'plotly.js/lib/core'
import histogram from 'plotly.js/lib/histogram'
import scatter from 'plotly.js/lib/scatter'
import type { Data } from 'plotly.js'
import createPlotlyComponent from 'react-plotly.js/factory'
import type { Point } from './types'

Plotly.register([scatter, histogram])
const Plot = createPlotlyComponent(Plotly)

const baseLayout = {
  paper_bgcolor: 'rgba(0,0,0,0)',
  plot_bgcolor: 'rgba(0,0,0,0)',
  font: { family: 'Inter, Arial, sans-serif', color: '#64748b', size: 11 },
  margin: { l: 54, r: 24, t: 18, b: 48 },
  showlegend: false,
  hovermode: 'x unified' as const,
  xaxis: { gridcolor: '#eef1f4', linecolor: '#d8dee5', tickfont: { color: '#718096' } },
  yaxis: { gridcolor: '#eef1f4', zeroline: false, tickfont: { color: '#718096' } },
}

const config = { displayModeBar: false, responsive: true }

export function VolatilityChart({
  series,
  median,
  quantiles,
}: {
  series: Point[]
  median: number | null
  quantiles: Record<string, number> | null
}) {
  const dates = series.map((point) => point.date)
  const traces: Data[] = []
  if (quantiles && dates.length) {
    traces.push({
      x: dates,
      y: dates.map(() => quantiles.q25 * 100),
      type: 'scatter',
      mode: 'lines',
      line: { color: 'rgba(54,111,135,0)', width: 0 },
      hoverinfo: 'skip',
      showlegend: false,
    })
    traces.push({
      x: dates,
      y: dates.map(() => quantiles.q75 * 100),
      type: 'scatter',
      mode: 'lines',
      fill: 'tonexty',
      fillcolor: 'rgba(50,105,130,0.11)',
      line: { color: 'rgba(54,111,135,0)', width: 0 },
      hoverinfo: 'skip',
      showlegend: false,
    })
  }
  if (median !== null)
    traces.push({
      x: dates,
      y: dates.map(() => median * 100),
      type: 'scatter',
      mode: 'lines',
      line: { color: '#a3afb8', width: 1.5, dash: 'dash' },
      name: 'Médiane historique',
      hovertemplate: '%{y:.1f} %<extra>Médiane</extra>',
    })
  traces.push({
    x: dates,
    y: series.map((point) => (point.value === null ? null : point.value * 100)),
    type: 'scatter',
    mode: 'lines',
    connectgaps: false,
    line: { color: '#1b5d70', width: 2.8 },
    name: 'Volatilité',
    hovertemplate: '%{x}<br>%{y:.1f} %<extra>Volatilité</extra>',
  })
  return (
    <Plot
      data={traces}
      layout={{
        ...baseLayout,
        autosize: true,
        height: 340,
        yaxis: {
          ...baseLayout.yaxis,
          title: { text: 'Volatilité annualisée (%)', font: { size: 11 } },
        },
      }}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '340px' }}
    />
  )
}

export function DistributionChart({
  values,
  current,
}: {
  values: number[]
  current: number | null
}) {
  const percentValues = values.map((value) => value * 100)
  return (
    <Plot
      data={[
        {
          x: percentValues,
          type: 'histogram',
          marker: { color: '#a9c6c9', line: { color: '#fff', width: 1 } },
          opacity: 0.9,
          hovertemplate: '%{x:.1f} %<br>%{y} observations<extra></extra>',
        },
      ]}
      layout={{
        ...baseLayout,
        autosize: true,
        height: 340,
        bargap: 0.04,
        xaxis: {
          ...baseLayout.xaxis,
          title: { text: 'Volatilité annualisée (%)', font: { size: 11 } },
        },
        yaxis: { ...baseLayout.yaxis, title: { text: 'Observations', font: { size: 11 } } },
        shapes:
          current === null
            ? []
            : [
                {
                  type: 'line',
                  x0: current * 100,
                  x1: current * 100,
                  y0: 0,
                  y1: 1,
                  yref: 'paper',
                  line: { color: '#bf7945', width: 2.5 },
                },
              ],
      }}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '340px' }}
    />
  )
}

export function PriceChart({ series, currency }: { series: Point[]; currency: string }) {
  return (
    <Plot
      data={[
        {
          x: series.map((point) => point.date),
          y: series.map((point) => point.value),
          type: 'scatter',
          mode: 'lines',
          connectgaps: false,
          line: { color: '#718a9c', width: 2 },
          fill: 'tozeroy',
          fillcolor: 'rgba(113,138,156,0.08)',
          hovertemplate: `%{x}<br>%{y:.2f} ${currency}<extra>Cours ajusté</extra>`,
        },
      ]}
      layout={{
        ...baseLayout,
        autosize: true,
        height: 260,
        yaxis: {
          ...baseLayout.yaxis,
          title: { text: `Cours ajusté (${currency})`, font: { size: 11 } },
        },
      }}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '260px' }}
    />
  )
}
