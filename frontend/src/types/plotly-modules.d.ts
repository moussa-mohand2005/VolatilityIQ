declare module 'plotly.js/lib/core' {
  import type * as Plotly from 'plotly.js'
  const core: typeof Plotly
  export default core
}

declare module 'plotly.js/lib/scatter' {
  import type { PlotlyModule } from 'plotly.js'
  const scatter: PlotlyModule
  export default scatter
}

declare module 'plotly.js/lib/histogram' {
  import type { PlotlyModule } from 'plotly.js'
  const histogram: PlotlyModule
  export default histogram
}

declare module 'plotly.js/lib/locales/fr' {
  import type { PlotlyModule } from 'plotly.js'
  const french: PlotlyModule
  export default french
}
