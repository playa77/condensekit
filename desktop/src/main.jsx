import { KEYBINDS_AREA, PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, host } from '@hermes/plugin-sdk'

import { SettingsPage } from './components/SettingsPanel.jsx'
import { Workbench } from './Workbench.jsx'
import { CSS } from './styles.js'

function installStyles(ctx) {
  const existing = document.getElementById('condensekit-desktop-style')
  if (existing) existing.remove()
  const style = document.createElement('style')
  style.id = 'condensekit-desktop-style'
  style.textContent = CSS
  document.head.append(style)
  ctx.onDispose(() => style.remove())
}

const WORKBENCH_ROUTE = '/condensekit'

function openWorkbench() {
  host.navigate(WORKBENCH_ROUTE)
}

export default {
  id: 'condensekit',
  name: 'Condense',
  description: 'Document condensation, translation, analysis and research workbench with a persistent mixed task list.',
  defaultEnabled: false,
  register(ctx) {
    installStyles(ctx)
    // A route plus a sidebar/rail row is the discoverable native plugin pattern.
    // The palette and keybind use the same route, so every entry point shows the
    // identical workbench page instead of a separate unlinked surface.
    ctx.register({
      id: 'page',
      area: ROUTES_AREA,
      data: { path: WORKBENCH_ROUTE },
      render: () => <Workbench ctx={ctx} />
    })
    ctx.register({
      id: 'nav',
      area: SIDEBAR_NAV_AREA,
      order: 45,
      data: { path: WORKBENCH_ROUTE, label: 'Condense', codicon: 'list-filter' }
    })
    ctx.register({
      id: 'palette',
      area: PALETTE_AREA,
      data: {
        id: 'condensekit.open',
        label: 'Condense: Open workbench',
        keywords: ['condense', 'condensekit', 'summarize', 'translate', 'documents'],
        run: () => openWorkbench()
      }
    })
    ctx.register({
      id: 'keybind',
      area: KEYBINDS_AREA,
      data: {
        id: 'condensekit.openWorkbench',
        label: 'Condense: Open workbench',
        category: 'Condense',
        defaults: ['mod+alt+shift+c'],
        run: () => openWorkbench()
      }
    })
    if (typeof ctx.registerSettingsPage === 'function') {
      ctx.registerSettingsPage({
        id: 'settings',
        title: 'CondenseKit',
        icon: 'list-filter',
        render: () => <SettingsPage ctx={ctx} />
      })
    }
  }
}
