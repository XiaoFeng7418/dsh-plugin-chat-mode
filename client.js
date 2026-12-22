/**
 * Browser half of dsh-plugin-chat-mode.
 *
 * Registers the two composer toggles that mirror the DeepSeek web UI:
 * thinking (off <-> high) and web search (off <-> on). The thinking toggle
 * reads and writes the same per-session model directory the composer's model
 * seat uses, so the button, the seat and `/think` stay in sync. The web toggle
 * runs the local `/web` command, which is answered on the Host without any
 * model request.
 *
 * Visuals follow DeepSeek's open-source chat front end,
 * https://github.com/deepseek-ai/chat-demo (MIT, Copyright (c) 2026 DeepSeek):
 * the toggle geometry, the selected/hover treatment and the 14px outline
 * vocabulary come from `src/components/chatInput/ChatInput.module.css` and
 * `src/components/base/icons.tsx` in that repository; the two glyphs below are
 * now composed as layered, independently animated parts. See NOTICE.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-chat-mode',
  factory(require) {
    const React = require('react')

    const CHAT_PRESET = 'chat-mode'
    const STYLE_ID = 'chat-mode-toggles-styles'
    const WEB_CACHE_LIMIT = 256

    // Scope the button reset to our slot. The tooltip mounts under body to escape clipping.
    const STYLES = `
.chat-mode-toggles {
  --cm-label: #3863fd;
  --cm-neutral: #101114;
  --cm-border: rgba(0, 0, 0, 0.10);
  --cm-selected-border: rgba(56, 99, 253, 0.36);
  --cm-soft: rgba(56, 99, 253, 0.09);
  --cm-hover: rgba(15, 30, 75, 0.06);
  --cm-selected-hover: rgba(56, 99, 253, 0.14);
  --cm-focus: #3863fd;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.chat-mode-toggles[data-theme='dark'] {
  --cm-label: #a0b4ff;
  --cm-neutral: #d1d5df;
  --cm-border: rgba(255, 255, 255, 0.18);
  --cm-selected-border: rgba(124, 151, 255, 0.38);
  --cm-soft: rgba(124, 151, 255, 0.16);
  --cm-hover: rgba(255, 255, 255, 0.04);
  --cm-selected-hover: rgba(124, 151, 255, 0.23);
  --cm-focus: #a0b4ff;
}
/*
 * Selectors are deliberately container-scoped and doubled (element + class) so
 * the Electron host's own button reset cannot repaint a square black border
 * or an outline on top of the pill: every border/outline/appearance property is
 * declared here explicitly with the same or higher specificity.
 */
.chat-mode-toggles button.chat-mode-toggle {
  box-sizing: border-box;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 34px;
  margin: 0;
  padding: 0 10px;
  border-radius: 18px;
  border-style: solid;
  border-width: 1px;
  border-color: var(--cm-border);
  appearance: none;
  -webkit-appearance: none;
  background-color: transparent;
  background-clip: padding-box;
  background-image: none;
  box-shadow: none;
  color: var(--cm-neutral);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  outline: none;
  transition:
    background-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    border-color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}
.chat-mode-toggles button.chat-mode-toggle:hover {
  background-color: var(--cm-hover);
}
.chat-mode-toggles button.chat-mode-toggle[aria-pressed='true'] {
  background-color: var(--cm-soft);
  border-color: var(--cm-selected-border);
  color: var(--cm-label);
}
.chat-mode-toggles button.chat-mode-toggle[aria-pressed='true']:hover {
  background-color: var(--cm-selected-hover);
}
.chat-mode-toggles button.chat-mode-toggle:focus-visible {
  box-shadow: 0 0 0 2px var(--cm-focus);
}
.chat-mode-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}
.chat-mode-icon svg {
  display: block;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}
.chat-mode-tooltip {
  position: fixed;
  z-index: 2147483647;
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100vw - 16px);
  padding: 4px 10px;
  border-radius: 10px;
  background-color: #2b2b2e;
  color: #ffffff;
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  font-weight: 400;
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: none;
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 150ms ease, transform 150ms ease;
}
.chat-mode-tooltip[data-visible='true'] {
  opacity: 1;
  transform: translateY(0);
}
@media (prefers-reduced-motion: reduce) {
  .chat-mode-toggles button.chat-mode-toggle,
  .chat-mode-tooltip {
    transition: none;
  }
}
`

    /** Read one snapshot store through React's external-store contract. */
    function useSnapshot(store) {
      return React.useSyncExternalStore(
        React.useCallback((listener) => store ? store.subscribe(listener) : () => {}, [store]),
        () => store?.getSnapshot(),
      )
    }

    /** Localized label without depending on a locale namespace of our own. */
    function label(zh, en) {
      return typeof navigator !== 'undefined' && /^zh/i.test(navigator.language ?? '') ? zh : en
    }

    /**
     * Light or dark, decided from the host's own base background. The host
     * switches themes by swapping CSS variables, so the resolved color is the
     * only reliable signal and it works for a manual toggle as well as the
     * system preference.
     */
    function detectTheme() {
      let probe
      try {
        probe = document.createElement('div')
        probe.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px;'
          + 'background-color:var(--dsw-alias-bg-base,#ffffff)'
        document.body.appendChild(probe)
        const value = getComputedStyle(probe).backgroundColor
        const match = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(value)
        if (match === null) return 'light'
        const [r, g, b] = [match[1], match[2], match[3]].map((part) => Number(part) / 255)
        const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
        return luminance < 0.4 ? 'dark' : 'light'
      } catch {
        return 'light'
      } finally {
        probe?.remove()
      }
    }

    /** Install the stylesheet once per page. */
    function ensureStyles() {
      if (typeof document === 'undefined') return
      if (document.getElementById(STYLE_ID) !== null) return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = STYLES
      document.head.appendChild(style)
    }

    // Sampled in a 14 x 14 viewBox. Keep the timelines outside React's render
    // path and let the browser interpolate the geometry between measured poses.
    const DURATION = 420
    const THINK_POSES = [
      // ms, +45° ry, -45° ry, centre r
      [0,   3.36, 3.36, 1.05],
      [50,  2.61, 3.36, 0.85],
      [85,  2.06, 3.36, 0.70],
      [136, 1.73, 2.61, 0.58],
      [186, 2.21, 2.05, 0.53],
      [236, 2.53, 1.73, 0.60],
      [269, 2.66, 1.96, 0.73],
      [303, 3.09, 2.40, 0.84],
      [336, 3.36, 2.53, 0.94],
      [370, 3.36, 2.66, 1.00],
      [420, 3.36, 2.85, 1.03],
    ]
    const THINK_TRACKS = ['ry', 'ry', 'r'].map((key, i) => THINK_POSES.map(pose => ({
      offset: pose[0] / DURATION, [key]: `${pose[i + 1]}px`,
    })))

    // A signed half-ellipse made of two cubic curves. At width zero it becomes
    // a visible straight meridian. Both poles and the stroke width stay fixed.
    function meridian(width) {
      const x = (7 + width).toFixed(3)
      const control = (7 + 0.552285 * width).toFixed(3)
      return `M7 1.04 C${control} 1.04 ${x} 3.708 ${x} 7 C${x} 10.292 ${control} 12.96 7 12.96`
    }
    const GLOBE_POSES = [
      // ms, left, middle and right equatorial offsets from the centre
      [0,   -5.96, -2.53, 2.53],
      [42,  -5.96, -2.47, 2.60],
      [84,  -5.94, -2.31, 2.79],
      [126, -5.89, -1.97, 3.21],
      [161, -5.75, -1.43, 3.78],
      [194, -5.34, -0.54, 4.60],
      [210, -5.03,  0.00, 5.03],
    ]
    // The second half mirrors the first across the vertical axis.
    const GLOBE_TRACKS = [1, 2, 3].map(i => {
      const frames = GLOBE_POSES.map(pose => ({ offset: pose[0] / DURATION, d: `path("${meridian(pose[i])}")` }))
      for (let j = GLOBE_POSES.length - 2; j >= 0; j--) {
        const pose = GLOBE_POSES[j]
        frames.push({ offset: 1 - pose[0] / DURATION, d: `path("${meridian(-pose[4 - i])}")` })
      }
      return frames
    })

    /**
     * Resting SVG attributes always reflect the current selection, including
     * first paint, reduced motion and browsers without Web Animations. A quick
     * second click reverses the same playheads at their current time.
     */
    function useIconMotion(active, tracks) {
      const svg = React.useRef(null)
      const previous = React.useRef(active)
      const animations = React.useRef([])
      React.useLayoutEffect(() => {
        const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
        const cancel = () => {
          for (const animation of animations.current) animation.cancel()
          animations.current = []
        }
        media?.addEventListener('change', cancel)
        return () => {
          media?.removeEventListener('change', cancel)
          cancel()
        }
      }, [])
      React.useLayoutEffect(() => {
        if (previous.current === active) return
        previous.current = active
        const layers = svg.current?.children
        if (!layers?.[0]?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
        if (animations.current.length) {
          for (const animation of animations.current) animation.reverse()
          return
        }
        animations.current = tracks.map((track, i) => {
          const animation = layers[i].animate(track, DURATION)
          if (!active) {
            animation.currentTime = DURATION
            animation.reverse()
          }
          return animation
        })
      }, [active, tracks])
      return svg
    }

    const iconProps = {
      viewBox: '0 0 14 14', fill: 'none', stroke: 'currentColor', strokeWidth: 1.22,
      'aria-hidden': true, focusable: 'false',
    }
    function ThinkIcon({ active }) {
      const ref = useIconMotion(active, THINK_TRACKS)
      const [, first, second, radius] = active ? THINK_POSES.at(-1) : THINK_POSES[0]
      const orbit = { cx: 7, cy: 7, rx: 7.16 }
      return React.createElement('svg', { ...iconProps, ref },
        React.createElement('ellipse', { ...orbit, ry: first, transform: 'rotate(45 7 7)' }),
        React.createElement('ellipse', { ...orbit, ry: second, transform: 'rotate(-45 7 7)' }),
        React.createElement('circle', { cx: 7, cy: 7, r: radius, stroke: 'none', fill: 'currentColor' }),
      )
    }

    function GlobeIcon({ active }) {
      const ref = useIconMotion(active, GLOBE_TRACKS)
      return React.createElement('svg', { ...iconProps, ref },
        [1, 2, 3].map(i => React.createElement('path', {
          key: i, d: meridian(active ? -GLOBE_POSES[0][4 - i] : GLOBE_POSES[0][i]),
        })),
        React.createElement('circle', { cx: 7, cy: 7, r: 5.96 }),
        React.createElement('line', { x1: 1.04, y1: 7, x2: 12.96, y2: 7 }),
      )
    }

    /**
     * Own an ephemeral body-level layer rather than a button pseudo-element:
     * a child's z-index cannot escape a composer's overflow or stacking context.
     * Only textContent is written, and no ReactDOM dependency is needed.
     */
    function useBodyTooltip(text) {
      const state = React.useRef({ tip: null, timer: null, anchor: null })
      const hide = () => {
        clearTimeout(state.current.timer)
        state.current.timer = null
        state.current.tip?.remove()
        state.current.tip = null
      }
      const position = () => {
        const { tip, anchor } = state.current
        if (tip === null || anchor === null) return
        if (!anchor.isConnected) return hide()
        const rect = anchor.getBoundingClientRect()
        const bubble = tip.getBoundingClientRect()
        const left = Math.max(8, Math.min(
          rect.left + (rect.width - bubble.width) / 2,
          window.innerWidth - bubble.width - 8,
        ))
        const above = rect.top - bubble.height - 4
        const top = Math.max(8, Math.min(
          above >= 8 ? above : rect.bottom + 4,
          window.innerHeight - bubble.height - 8,
        ))
        tip.style.left = `${left}px`
        tip.style.top = `${top}px`
      }
      React.useEffect(() => {
        // Scrolling can move the anchor behind a clipped composer boundary.
        // Dismiss rather than leave an orphaned bubble over unrelated content.
        window.addEventListener('scroll', hide, true)
        window.addEventListener('resize', position)
        return () => {
          hide()
          window.removeEventListener('scroll', hide, true)
          window.removeEventListener('resize', position)
        }
      }, [text])
      return {
        enter(event) {
          if (event.pointerType === 'touch') return
          hide()
          state.current.anchor = event.currentTarget
          state.current.timer = setTimeout(() => {
            state.current.timer = null
            if (!state.current.anchor?.isConnected) return
            const tip = document.createElement('div')
            tip.className = 'chat-mode-tooltip'
            tip.setAttribute('role', 'tooltip')
            tip.textContent = text
            document.body.appendChild(tip)
            state.current.tip = tip
            position() // Resolves the hidden layout before starting the fade.
            tip.setAttribute('data-visible', 'true')
          }, 220)
        },
        leave() {
          hide()
          state.current.anchor = null
        },
        blur: hide,
      }
    }

    /** A pill stays a pointer target even while its command is in flight. */
    function Toggle(props) {
      const tooltip = useBodyTooltip(props.tooltip)
      return React.createElement(
        'button',
        {
          type: 'button',
          className: props.className,
          'aria-description': props.tooltip,
          'aria-pressed': props.active,
          'aria-disabled': props.unavailable || undefined,
          onClick: props.onClick,
          onPointerEnter: tooltip.enter,
          onKeyDown: (event) => { if (event.key === 'Escape') tooltip.leave() },
          onPointerLeave: tooltip.leave,
          onBlur: tooltip.blur,
        },
        React.createElement('span', { className: 'chat-mode-icon' }, props.icon),
        React.createElement('span', null, props.label),
      )
    }

    /** Match both route keys. Providers can expose different efforts for the same model id. */
    function thinkingToggle(directory, { isUnselected, modelSelectable }) {
      const selection = directory.pending ?? directory.current
      const group = directory.groups?.find(group => group.id === selection?.provider)
      const model = group?.models.find(model => model.id === selection?.model)
      // Only older directories without a catalog need the legacy fallback.
      const levels = directory.groups == null ? ['off', 'high']
        : (model?.reasoning?.efforts ?? []).map(level => level.id).filter(id => id !== 'auto')
      const defaultEffort = model?.reasoning?.defaultEffort
      const firstOff = !directory.pending && /^deepseek/i.test(selection?.provider) && isUnselected?.()
      const effort = selection?.reasoningEffort === 'auto' ? defaultEffort
        : selection?.reasoningEffort ?? (firstOff ? 'off' : defaultEffort)
      const active = effort != null && effort !== 'auto' && effort !== 'off'
      const enabled = levels.includes('high') ? 'high'
        : levels.includes(defaultEffort) && defaultEffort !== 'off' ? defaultEffort
        : levels.find(id => id !== 'off')
      // rc.2 may keep a stale selection and catalog during a refresh.
      const unavailable = !selection || modelSelectable?.() === false
        || directory.routable === false || directory.routable === null
        || !levels.includes('off') || !enabled
      return { active, next: active ? 'off' : enabled, unavailable }
    }

    function webReceipt(name, result) {
      if (result?.kind !== 'success' || typeof result.text !== 'string') return
      if (name === 'web') {
        const match = /^联网已(开启|关闭)：/.exec(result.text)
        if (match) return match[1] === '开启'
      } else if (name === 'chat') {
        const match = /^会话状态：.*?\bweb=(on|off)\b/.exec(result.text)
        if (match) return match[1] === 'on'
      }
    }

    /** The two toggles, hidden unless this session runs the chat preset. */
    function ChatToggles(props) {
      const preset = useSnapshot(props.presetStore)
      // The slot stays mounted for other presets. Only listen for our return.
      const enabled = preset === CHAT_PRESET
      const directory = useSnapshot(enabled ? props.directoryStore : null)
      const { sessionId, pendingWeb, webState, rememberedWeb, subscribeWeb } = props
      const readWeb = React.useCallback(() => {
        return pendingWeb.get(sessionId)?.next ?? webState.get(sessionId) ?? rememberedWeb(sessionId) ?? false
      }, [sessionId, pendingWeb, webState, rememberedWeb])
      const [webSnapshot, setWeb] = React.useState(() => enabled ? readWeb() : undefined)
      const [theme, setTheme] = React.useState('light')
      // A ref, not state: it must already be true for a second click in the
      // same tick, and a busy render must never turn the button into a
      // disabled control.
      const thinkingInFlight = React.useRef(false)

      const toggleThinking = React.useCallback(async () => {
        if (thinkingInFlight.current || props.presetStore.getSnapshot() !== CHAT_PRESET) return
        const snapshot = props.directoryStore.getSnapshot()
        const { current, pending } = snapshot
        if (!current || pending) return
        const { next, unavailable } = thinkingToggle(snapshot, props)
        if (unavailable) return
        thinkingInFlight.current = true
        try {
          await props.select({ provider: current.provider, model: current.model, reasoningEffort: next })
        } catch {
          /* the model seat surfaces its own failure toast */
        } finally {
          thinkingInFlight.current = false
        }
      }, [props])

      /**
       * Optimistic web toggle.
       *
       * The pressed state flips before the command is sent, so the button never
       * looks stuck behind the command round trip. A failed command rolls the
       * visual state back to the previous value and leaves
       * the remembered value untouched (it is only written on success).
       */
      const toggleWeb = React.useCallback(async () => {
        if (pendingWeb.has(sessionId) || props.presetStore.getSnapshot() !== CHAT_PRESET) return
        const previous = readWeb()
        const ticket = { next: !previous }
        pendingWeb.set(sessionId, ticket)
        props.publishWeb(sessionId, ticket.next)
        let confirmed
        try {
          const response = await props.runCommand(ticket.next ? '/web on' : '/web off')
          if (response?.ok) confirmed = webReceipt('web', response.value?.result)
        } catch {
          /* the transcript surfaces command failures */
        }
        // A typed confirmation can supersede this click and unlock a new one.
        if (pendingWeb.get(sessionId) !== ticket) return
        pendingWeb.delete(sessionId)
        if (confirmed === undefined) props.publishWeb(sessionId, previous)
        else props.rememberWeb(sessionId, confirmed)
      }, [props, pendingWeb, sessionId, readWeb])

      React.useLayoutEffect(() => {
        if (!enabled) return
        ensureStyles()
        const sync = () => setTheme(detectTheme())
        sync()
        const observer = new MutationObserver(sync)
        observer.observe(document.documentElement, { attributes: true })
        observer.observe(document.body, { attributes: true })
        return () => observer.disconnect()
      }, [enabled])

      React.useLayoutEffect(() => {
        if (!enabled) {
          setWeb(undefined)
          return
        }
        const unsubscribe = subscribeWeb(sessionId, setWeb)
        setWeb(readWeb()) // Catch changes between the first render and subscription.
        return unsubscribe
      }, [enabled, subscribeWeb, sessionId, readWeb])

      if (preset !== CHAT_PRESET) return null
      // Seed a returning icon before its first render, not via a toggle animation.
      const web = webSnapshot ?? readWeb()
      // DSH publishes pending immediately and clears it on success or failure.
      const { active: thinking, unavailable } = thinkingToggle(directory, props)

      return React.createElement(
        'div',
        { className: 'chat-mode-toggles', 'data-theme': theme },
        React.createElement(Toggle, {
          active: thinking,
          unavailable,
          tooltip: unavailable
            ? label('当前模型无法切换深度思考', 'DeepThink cannot be toggled for this model')
            : label('先思考后回答，解决推理问题', 'Think before answering to solve reasoning tasks'),
          onClick: toggleThinking,
          className: 'chat-mode-toggle chat-toggle-thinking',
          icon: React.createElement(ThinkIcon, { active: thinking }),
          label: label('深度思考', 'DeepThink'),
        }),
        React.createElement(Toggle, {
          active: web,
          tooltip: label('按需搜索网页', 'Search the web as needed'),
          onClick: toggleWeb,
          className: 'chat-mode-toggle chat-toggle-web',
          icon: React.createElement(GlobeIcon, { active: web }),
          label: label('智能搜索', 'Search'),
        }),
      )
    }

    return {
      inject: ['slots', 'sessions', 'modelDirectories', 'remote', 'remote.commands'],
      apply(ctx) {
        const webState = new Map()
        // A request belongs to its session, not to a particular composer mount.
        const pendingWeb = new Map()
        const listeners = new Map()
        const trimWebState = () => {
          for (const id of webState.keys()) {
            if (webState.size <= WEB_CACHE_LIMIT) break
            if (!listeners.has(id) && !pendingWeb.has(id)) webState.delete(id)
          }
        }
        const subscribeWeb = (id, listener) => {
          if (!listeners.has(id)) listeners.set(id, new Set())
          const group = listeners.get(id)
          group.add(listener)
          return () => {
            group.delete(listener)
            if (!group.size) listeners.delete(id)
            trimWebState()
          }
        }
        const publishWeb = (id, value) => {
          trimWebState()
          for (const listener of listeners.get(id) ?? []) listener(value)
        }
        const sessions = ctx.get('sessions')
        const directories = ctx.get('modelDirectories')
        const remote = ctx.get('remote')

        /**
         * Seed the web state from this browser's own memory. The Host state is
         * authoritative, but reading it would cost a visible command round trip;
         * every change (our button, a typed /web or /chat) updates this cache.
         */
        const rememberedWeb = (sessionId) => {
          try {
            const raw = window.localStorage.getItem(`chat-mode:web:${sessionId}`)
            return raw === 'on' ? true : raw === 'off' ? false : undefined
          } catch {
            return undefined
          }
        }
        const rememberWeb = (sessionId, value) => {
          webState.delete(sessionId) // Keep recent confirmations even without localStorage.
          webState.set(sessionId, value)
          try {
            window.localStorage.setItem(`chat-mode:web:${sessionId}`, value ? 'on' : 'off')
          } catch { /* private mode */ }
          publishWeb(sessionId, value)
        }

        // Command UI emits three positional arguments. Only a successful
        // status receipt carries state. Help, usage and errors do not.
        ctx.on('command/executed', (sessionId, name, result) => {
          const value = webReceipt(name, result)
          if (value === undefined) return
          pendingWeb.delete(sessionId)
          rememberWeb(sessionId, value)
        })

        // The right slot moves as the model seat changes width (Off ↔ High).
        // Anchor both pills to the attachment side, independent of that label.
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'chat-mode-toggles',
          order: 30,
          inject: (sessionId) => {
            const binding = sessions.binding(sessionId)
            const directory = directories.directoryFor(sessionId)
            return {
              sessionId,
              webState,
              pendingWeb,
              modelSelectable: () => {
                const address = sessions.subagentAddress?.(sessionId)
                return address == null || address.mode === 'continuable'
              },
              directoryStore: directory.store,
              isUnselected: () => binding.session.projections.faceOf('modelSelection')?.getSnapshot()?.next === null,
              presetStore: binding.session.projections.faceOf('agentPreset'),
              select: (selection) => directory.select(selection),
              runCommand: (line) => remote.commands.execute(sessionId, line, []),
              rememberedWeb,
              rememberWeb,
              subscribeWeb,
              publishWeb,
            }
          },
        }, (props) => React.createElement(ChatToggles, { ...props, key: props.sessionId })))
      },
    }
  },
})
