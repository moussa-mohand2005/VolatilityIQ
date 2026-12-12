import { usePresentation } from './presentation'
import Plotly from 'plotly.js/lib/core'
import histogram from 'plotly.js/lib/histogram'
import french from 'plotly.js/lib/locales/fr'
import scatter from 'plotly.js/lib/scatter'
import type { Config, Data, Layout } from 'plotly.js'
import createPlotlyComponent from 'react-plotly.js/factory'
import type { PlotParams } from 'react-plotly.js'
import type { Point, RegimePoint, RiskDetails } from './types'

Plotly.register([scatter, histogram, french])
const PlotlyChart = createPlotlyComponent(Plotly)

function Plot({
  layout,
  config,
  ...props
}: PlotParams & { layout: Partial<Layout>; config?: Partial<Config> }) {
  const { language, numberLocale, dateFormat } = usePresentation()
  const axis = layout.xaxis
  return (
    <PlotlyChart
      {...props}
      config={{ ...config, locale: language }}
      layout={{
        ...layout,
        separators: numberLocale === 'fr-FR' ? ', ' : '.,',
        xaxis:
          axis?.type === 'date' && dateFormat === 'iso'
            ? { ...axis, tickformat: '%Y-%m-%d', hoverformat: '%Y-%m-%d' }
            : axis,
      }}
    />
  )
}

const baseLayout = {
  paper_bgcolor: 'rgba(0,0,0,0)',
  plot_bgcolor: 'rgba(0,0,0,0)',
  font: { family: 'system-ui, sans-serif', color: '#b4c0d2', size: 11 },
  margin: { l: 54, r: 24, t: 18, b: 48 },
  showlegend: false,
  hovermode: 'x unified' as const,
  xaxis: { gridcolor: '#243044', linecolor: '#37465c', tickfont: { color: '#a3b0c4' } },
  yaxis: { gridcolor: '#243044', zeroline: false, tickfont: { color: '#a3b0c4' } },
}

const config = { displayModeBar: false, responsive: true }

export function AssetCurves({
  data,
  label,
  markers = false,
}: {
  data: { name: string; points: Point[] }[]
  label: string
  markers?: boolean
}) {
  const traces: Data[] = data.map(({ name, points }) => ({
    type: 'scatter',
    mode: markers ? 'lines+markers' : 'lines',
    name,
    connectgaps: false,
    x: points.map((point) => point.date),
    y: points.map((point) => point.value),
  }))
  return (
    <Plot
      data={traces}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '290px' }}
      layout={{
        ...baseLayout,
        height: 290,
        autosize: true,
        showlegend: true,
        legend: { orientation: 'h' },
        xaxis: { ...baseLayout.xaxis, type: 'date' },
        yaxis: { ...baseLayout.yaxis, title: { text: label } },
      }}
    />
  )
}

export function RiskReturnScatter({
  assets,
}: {
  assets: { name: string; risk: number; performance: number }[]
}) {
  const { t } = usePresentation()
  return (
    <Plot
      data={[
        {
          type: 'scatter',
          mode: 'markers+text',
          text: assets.map(({ name }) => name),
          textposition: 'top center',
          x: assets.map(({ risk }) => 100 * risk),
          y: assets.map(({ performance }) => 100 * performance),
          marker: { size: 9, color: '#a68bff' },
          hovertemplate: `%{text}<br>${t('Risque')} %{x:.1f} %<br>Performance %{y:.1f} %<extra></extra>`,
        },
      ]}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '290px' }}
      layout={{
        ...baseLayout,
        height: 290,
        autosize: true,
        hovermode: 'closest',
        xaxis: {
          ...baseLayout.xaxis,
          type: 'linear',
          title: { text: t(t('Volatilité annualisée (%)')) },
        },
        yaxis: { ...baseLayout.yaxis, title: { text: t('Performance cumulée (%)') } },
      }}
    />
  )
}

const regimeBands = ['very_low', 'low', 'typical', 'elevated', 'exceptional']

export function RegimeTimeline({ timeline }: { timeline: RegimePoint[] }) {
  const { t, formatPercentile, dateLabel, numeric } = usePresentation()
  return (
    <Plot
      data={[
        {
          type: 'scatter',
          mode: 'lines+markers',
          x: timeline.map(({ date }) => date),
          y: timeline.map(({ regime }) => (regime ? regimeBands.indexOf(regime) : null)),
          text: timeline.map(
            ({ date, percentile, reference_count }) =>
              `${dateLabel(date)}<br>${t('{rank} percentile · {count} observations antérieures', {
                rank: formatPercentile(percentile),
                count: numeric(reference_count),
              })}`,
          ),
          line: { shape: 'hv', color: '#a68bff', width: 2 },
          marker: { size: 3 },
          connectgaps: false,
          hovertemplate: '%{text}<extra></extra>',
        },
      ]}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '280px' }}
      layout={{
        ...baseLayout,
        height: 280,
        autosize: true,
        hovermode: 'closest',
        margin: { ...baseLayout.margin, l: 85 },
        xaxis: { ...baseLayout.xaxis, type: 'date' },
        yaxis: {
          ...baseLayout.yaxis,
          type: 'linear',
          tickmode: 'array',
          tickvals: [0, 1, 2, 3, 4],
          ticktext: [t('Très faible'), t('Faible'), t('Habituel'), t('Élevé'), t('Exceptionnel')],
          range: [-0.4, 4.4],
        },
      }}
    />
  )
}

export function VolatilityChart({
  series,
  median,
  quantiles,
  mean = null,
  extremes,
  highlightLatest = false,
}: {
  series: Point[]
  median: number | null
  quantiles: Record<string, number> | null
  mean?: number | null
  extremes?: readonly [number, number]
  highlightLatest?: boolean
}) {
  const { t, formatPercent } = usePresentation()
  const dates = series.map((point) => point.date)
  const latest = highlightLatest
    ? series.reduce<Point | null>((last, point) => (point.value === null ? last : point), null)
    : null
  const traces: Data[] = []
  if (quantiles?.q10 != null && quantiles.q90 != null && dates.length) {
    traces.push({
      x: dates,
      y: dates.map(() => quantiles.q10 * 100),
      type: 'scatter',
      mode: 'lines',
      line: { color: 'rgba(54,111,135,0)', width: 0 },
      hoverinfo: 'skip',
      showlegend: false,
      legendgroup: 'historical-range',
    })
    traces.push({
      x: dates,
      y: dates.map(() => quantiles.q90 * 100),
      type: 'scatter',
      mode: 'lines',
      fill: 'tonexty',
      fillcolor: 'rgba(91,156,211,0.22)',
      line: { color: 'rgba(54,111,135,0)', width: 0 },
      hoverinfo: 'skip',
      name: 'P10–P90',
      showlegend: true,
      legendgroup: 'historical-range',
    })
  }
  if (median !== null)
    traces.push({
      x: dates,
      y: dates.map(() => median * 100),
      type: 'scatter',
      mode: 'lines',
      line: { color: '#a3afb8', width: 1.5, dash: 'dash' },
      name: t('Médiane historique'),
      hovertemplate: t('%{y:.1f} %<extra>Médiane</extra>'),
    })
  if (mean !== null)
    traces.push({
      x: dates,
      y: dates.map(() => mean * 100),
      type: 'scatter',
      mode: 'lines',
      line: { color: '#62c8dd', width: 1.5, dash: 'dot' },
      name: t('Moyenne historique'),
      hovertemplate: `%{y:.1f} %<extra>${t('Moyenne')}</extra>`,
    })
  if (extremes) {
    for (const [index, level] of extremes.entries()) {
      traces.push({
        x: dates,
        y: dates.map(() => level * 100),
        type: 'scatter',
        mode: 'lines',
        name: index === 0 ? t('Minimum historique') : t('Maximum historique'),
        line: { color: '#a3afb8', width: 1, dash: 'dot' },
        visible: 'legendonly',
      })
    }
  }
  traces.push({
    x: dates,
    y: series.map((point) => (point.value === null ? null : point.value * 100)),
    type: 'scatter',
    mode: 'lines',
    connectgaps: false,
    line: { color: '#a68bff', width: 2.8 },
    name: t('Volatilité'),
    hovertemplate: t('%{x}<br>%{y:.1f} %<extra>Volatilité</extra>'),
  })
  if (latest?.value != null) {
    traces.push({
      x: [latest.date],
      y: [latest.value * 100],
      type: 'scatter',
      mode: 'markers',
      marker: { size: 7, color: '#a68bff', line: { width: 1, color: '#f1eaff' } },
      hoverinfo: 'skip',
      showlegend: false,
    })
  }
  return (
    <Plot
      data={traces}
      layout={{
        ...baseLayout,
        autosize: true,
        height: 276,
        showlegend: highlightLatest || mean !== null,
        legend: { orientation: 'h', font: { size: 10 }, y: -0.16 },
        annotations:
          latest?.value == null
            ? []
            : [
                {
                  x: latest.date,
                  y: latest.value * 100,
                  text: formatPercent(latest.value),
                  showarrow: false,
                  xanchor: 'right',
                  yanchor: 'bottom',
                  xshift: -8,
                  yshift: 7,
                  bgcolor: '#24203e',
                  bordercolor: '#a68bff',
                  borderpad: 4,
                  font: { color: '#f1eaff', size: 11 },
                },
              ],
        xaxis: { ...baseLayout.xaxis, type: 'date' },
        yaxis: {
          ...baseLayout.yaxis,
          title: { text: t('Volatilité annualisée (%)'), font: { size: 11 } },
        },
      }}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '276px' }}
    />
  )
}

export function DistributionChart({
  values,
  current,
  axisLabel,
}: {
  values: number[]
  current: number | null
  axisLabel?: string
}) {
  const { t } = usePresentation()
  const percentValues = values.map((value) => value * 100)
  return (
    <Plot
      data={[
        {
          x: percentValues,
          type: 'histogram',
          histnorm: 'percent',
          marker: { color: '#608dec', line: { color: '#172438', width: 1 } },
          opacity: 0.9,
          hovertemplate: t('%{x:.1f} %<br>%{y:.1f} % des observations<extra></extra>'),
        },
      ]}
      layout={{
        ...baseLayout,
        autosize: true,
        height: 276,
        bargap: 0.04,
        xaxis: {
          ...baseLayout.xaxis,
          type: 'linear',
          title: { text: axisLabel ?? t('Volatilité annualisée (%)'), font: { size: 11 } },
        },
        yaxis: {
          ...baseLayout.yaxis,
          ticksuffix: '%',
          title: { text: t('Observations'), font: { size: 11 } },
        },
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
                  line: { color: '#ffb760', width: 2.5 },
                },
              ],
      }}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '276px' }}
    />
  )
}

export function PriceChart({
  series,
  currency,
  drawdown,
}: {
  series: Point[]
  currency: string
  drawdown: Point[]
}) {
  const { t } = usePresentation()
  return (
    <Plot
      data={[
        {
          x: drawdown.map((point) => point.date),
          y: drawdown.map((point) => point.value),
          type: 'scatter',
          mode: 'lines',
          connectgaps: false,
          yaxis: 'y2',
          name: t('Repli'),
          line: { color: '#fa798d', width: 1 },
          fill: 'tozeroy',
          fillcolor: 'rgba(250, 100, 124, 0.22)',
          hovertemplate: `%{y:.1%}<extra>${t('Repli')}</extra>`,
        },
        {
          x: series.map((point) => point.date),
          y: series.map((point) => point.value),
          type: 'scatter',
          mode: 'lines',
          connectgaps: false,
          line: { color: '#5bd2f5', width: 2 },
          name: t('Cours ajusté'),
          hovertemplate: `%{x}<br>%{y:.2f} ${currency}<extra>${t('Cours ajusté')}</extra>`,
        },
      ]}
      layout={{
        ...baseLayout,
        autosize: true,
        height: 260,
        xaxis: { ...baseLayout.xaxis, type: 'date' },
        margin: { ...baseLayout.margin, r: 54 },
        yaxis2: {
          overlaying: 'y',
          side: 'right',
          tickformat: '.0%',
          tickfont: { color: '#fa798d' },
          showgrid: false,
          zeroline: false,
        },
        yaxis: {
          ...baseLayout.yaxis,
          title: { text: `${t('Cours ajusté')} (${currency})`, font: { size: 11 } },
        },
      }}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '260px' }}
    />
  )
}

export function VolatilityCone({ profiles }: { profiles: RiskDetails['cone'] }) {
  const { t } = usePresentation()
  const x = profiles.map(({ window }) => window)
  const lines: Data[] = ['q10', 'q50', 'q90'].map((quantile) => ({
    x,
    y: profiles.map(({ quantiles }) =>
      quantiles?.[quantile] == null ? null : quantiles[quantile] * 100,
    ),
    name: quantile.replace('q', 'P'),
    type: 'scatter',
    mode: 'lines+markers',
    connectgaps: false,
  }))
  lines.push({
    x,
    y: profiles.map(({ current }) => (current === null ? null : current * 100)),
    name: t('Actuel'),
    type: 'scatter',
    mode: 'markers',
    marker: { color: '#ffb760', size: 9 },
  })
  return (
    <Plot
      data={lines}
      config={config}
      useResizeHandler
      style={{ width: '100%', height: '290px' }}
      layout={{
        ...baseLayout,
        autosize: true,
        height: 290,
        showlegend: true,
        legend: { orientation: 'h' },
        xaxis: {
          ...baseLayout.xaxis,
          type: 'linear',
          tickmode: 'array',
          tickvals: x,
          title: { text: t('Séances') },
        },
        yaxis: { ...baseLayout.yaxis, ticksuffix: ' %' },
      }}
    />
  )
}
