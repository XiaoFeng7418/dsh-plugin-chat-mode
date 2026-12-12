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

    /**
     * One stylesheet for both toggles.
     *
     * Geometry follows the chat-demo controls:
     * 34px tall, 18px radius, 13px/20px medium label, a 1px light border when
     * off and DeepSeek blue when on. Neutrals come from DSH theme tokens; the
     * accent cannot, because `--dsw-alias-brand-primary` is the near-black
     * wordmark color rather than the UI blue, so the blue is pinned here and
     * the container switches palette by the detected theme (light/dark).
     *
     * The selected border stays translucent until hover. Tooltip styles live
     * outside this container because their body-level layer escapes clipping.
     */
    const STYLES = `
.chat-mode-toggles {
  --cm-accent: #4d6bfe;
  --cm-label: #4d6bfe;
  --cm-neutral: #4a4f57;
  --cm-border: rgba(0, 0, 0, 0.12);
  --cm-selected-border: rgba(77, 107, 254, 0.32);
  --cm-soft: rgba(77, 107, 254, 0.12);
  --cm-hover: rgba(0, 0, 0, 0.035);
  --cm-glow: rgba(77, 107, 254, 0.14);
  --cm-focus: rgba(77, 107, 254, 0.25);
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.chat-mode-toggles[data-theme='dark'] {
  --cm-accent: #7c97ff;
  --cm-label: #a0b4ff;
  --cm-neutral: #d1d5df;
  --cm-border: rgba(255, 255, 255, 0.18);
  --cm-selected-border: rgba(124, 151, 255, 0.38);
  --cm-soft: rgba(124, 151, 255, 0.16);
  --cm-hover: rgba(255, 255, 255, 0.04);
  --cm-glow: rgba(124, 151, 255, 0.14);
  --cm-focus: rgba(124, 151, 255, 0.32);
}
/*
 * Selectors are deliberately container-scoped and doubled (element + class) so
 * the Electron host's own button reset cannot repaint a square black border
 * or an outline on top of the pill: every border/outline/appearance property is
 * declared here explicitly with the same or higher specificity.
 */
.chat-mode-toggles button.chat-mode-toggle {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 34px;
  margin: 0;
  padding: 0 12px;
  border-radius: 18px;
  border-style: solid;
  border-width: 1px;
  border-color: var(--cm-border);
  appearance: none;
  -webkit-appearance: none;
  background-color: transparent;
  background-image: none;
  box-shadow: none;
  color: var(--dsw-alias-label-secondary, var(--cm-neutral));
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
    border-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    box-shadow 150ms cubic-bezier(0.4, 0, 0.2, 1),
    transform 150ms ease-out;
}
.chat-mode-toggles button.chat-mode-toggle::-moz-focus-inner {
  border: 0;
  padding: 0;
}
.chat-mode-toggles button.chat-mode-toggle:hover {
  background-color: var(--cm-hover);
}
.chat-mode-toggles button.chat-mode-toggle:active {
  transform: scale(0.96);
}
/* A mouse click must never leave a square outline; only keyboard focus gets one. */
.chat-mode-toggles button.chat-mode-toggle:focus {
  outline: none;
  box-shadow: none;
}
.chat-mode-toggles button.chat-mode-toggle:focus-visible {
  outline: none;
  border-color: var(--cm-accent);
  box-shadow: 0 0 0 2px var(--cm-focus);
}
.chat-mode-toggles button.chat-mode-toggle[aria-pressed='true'] {
  background-color: var(--cm-soft);
  border-color: var(--cm-selected-border);
  color: var(--cm-label);
  box-shadow: none;
}
.chat-mode-toggles button.chat-mode-toggle[aria-pressed='true']:hover {
  border-color: var(--cm-accent);
  box-shadow: 0 0 0 2px var(--cm-glow);
}
.chat-mode-toggles button.chat-mode-toggle[aria-pressed='true']:focus-visible {
  border-color: var(--cm-accent);
  box-shadow: 0 0 0 2px var(--cm-focus);
}
/*
 * One-shot activation motion.
 *
 * data-turn is the direction marker written only for the render that follows
 * a state change ('on' for off -> on, 'off' for on -> off) and removed again
 * once the window closes, so every animation below runs exactly once, never
 * loops, and never hangs off the resting [aria-pressed] state. Each icon part
 * animates on its own layer; the <svg> itself never rotates as a whole.
 */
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
/* Layered atom: two elliptical orbits and a fixed centre core. */
.cm-think-orbits {
  transform-box: view-box;
  transform-origin: 7px 7px;
}
.chat-mode-toggle[data-turn='on'] .cm-think-orbits {
  animation: cm-think-turn-on 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='off'] .cm-think-orbits {
  animation: cm-think-turn-off 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
/*
 * Positive rotation is clockwise in SVG screen coordinates. Both orbits
 * sweep together around the fixed nucleus; a half turn is visually identical
 * to their resting pose. Solid strokes preserve a crisp silhouette throughout.
 */
@keyframes cm-think-turn-on {
  from { transform: rotate(0deg); }
  to { transform: rotate(180deg); }
}
@keyframes cm-think-turn-off {
  from { transform: rotate(0deg); }
  to { transform: rotate(-180deg); }
}
/*
 * The resting globe has two curved longitudes and no vertical centre line.
 * Projected arcs fade out as they flatten, then fade in as they curve away
 * from the centre, so a near-zero projection never draws a moving bar.
 * The four arc projections retain their half-radius spacing and fixed poles.
 */
.cm-globe-meridian {
  transform-box: view-box;
  transform-origin: 7px 7px;
}
.cm-globe-meridian-0 {
  transform: scaleX(-1);
  opacity: 0;
}
.cm-globe-meridian-1 {
  transform: scaleX(-0.5);
}
.cm-globe-meridian-2 {
  transform: scaleX(0.001);
  opacity: 0;
}
.cm-globe-meridian-3 {
  transform: scaleX(0.5);
}
.chat-mode-toggle[data-turn='on'] .cm-globe-meridian-0 {
  animation: cm-globe-turn-on-0 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-enter 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='on'] .cm-globe-meridian-1 {
  animation: cm-globe-turn-on-1 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-approach-axis 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='on'] .cm-globe-meridian-2 {
  animation: cm-globe-turn-on-2 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-leave-axis 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='on'] .cm-globe-meridian-3 {
  animation: cm-globe-turn-on-3 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-exit 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='off'] .cm-globe-meridian-0 {
  animation: cm-globe-turn-off-0 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-enter 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='off'] .cm-globe-meridian-1 {
  animation: cm-globe-turn-off-1 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-approach-axis 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='off'] .cm-globe-meridian-2 {
  animation: cm-globe-turn-off-2 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-leave-axis 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
.chat-mode-toggle[data-turn='off'] .cm-globe-meridian-3 {
  animation: cm-globe-turn-off-3 500ms cubic-bezier(0.22, 1, 0.36, 1),
    cm-globe-exit 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
/* Opacity has its own track so the 20%/80% keys cannot change scale easing. */
@keyframes cm-globe-enter {
  from { opacity: 0; }
  20%, to { opacity: 1; }
}
@keyframes cm-globe-exit {
  from, 80% { opacity: 1; }
  to { opacity: 0; }
}
/* Match opacity to curvature; flattened arcs disappear at the centre. */
@keyframes cm-globe-approach-axis {
  from { opacity: 1; }
  to { opacity: 0; }
}
@keyframes cm-globe-leave-axis {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes cm-globe-turn-on-0 {
  from { transform: scaleX(-1); }
  to { transform: scaleX(-0.5); }
}
@keyframes cm-globe-turn-on-1 {
  from { transform: scaleX(-0.5); }
  to { transform: scaleX(-0.001); }
}
@keyframes cm-globe-turn-on-2 {
  from { transform: scaleX(0.001); }
  to { transform: scaleX(0.5); }
}
@keyframes cm-globe-turn-on-3 {
  from { transform: scaleX(0.5); }
  to { transform: scaleX(1); }
}
@keyframes cm-globe-turn-off-0 {
  from { transform: scaleX(1); }
  to { transform: scaleX(0.5); }
}
@keyframes cm-globe-turn-off-1 {
  from { transform: scaleX(0.5); }
  to { transform: scaleX(0.001); }
}
@keyframes cm-globe-turn-off-2 {
  from { transform: scaleX(-0.001); }
  to { transform: scaleX(-0.5); }
}
@keyframes cm-globe-turn-off-3 {
  from { transform: scaleX(-0.5); }
  to { transform: scaleX(-1); }
}
.chat-mode-tooltip {
  position: fixed;
  z-index: 2147483647;
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100vw - 16px);
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background-color: #1f2329;
  color: #ffffff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22);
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
/*
 * No :disabled rules on purpose. A running /web command keeps the button
 * fully interactive (optimistic state + a ref lock in JS), so the platform's
 * not-allowed cursor can never appear over it.
 */
@media (prefers-reduced-motion: reduce) {
  .chat-mode-toggles button.chat-mode-toggle,
  .chat-mode-tooltip,
  .chat-mode-toggle .chat-mode-icon,
  .chat-mode-toggle .chat-mode-icon svg,
  .chat-mode-toggle .cm-think-orbits,
  .chat-mode-toggle .cm-globe-meridian {
    transition: none !important;
    animation: none !important;
  }
  .chat-mode-toggles button.chat-mode-toggle:active {
    transform: none;
  }
}
`

    /** Read one snapshot store through React's external-store contract. */
    function useSnapshot(store) {
      return React.useSyncExternalStore(
        (listener) => store.subscribe(listener),
        () => store.getSnapshot(),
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
      try {
        const probe = document.createElement('div')
        probe.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px;'
          + 'background-color:var(--dsw-alias-bg-base,#ffffff)'
        document.body.appendChild(probe)
        const value = getComputedStyle(probe).backgroundColor
        probe.remove()
        const match = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(value)
        if (match === null) return 'light'
        const [r, g, b] = [match[1], match[2], match[3]].map((part) => Number(part) / 255)
        const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
        return luminance < 0.4 ? 'dark' : 'light'
      } catch {
        return 'light'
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

    /**
     * 14px "think" glyph, rebuilt as a layered atom: two tilted elliptical
     * orbits in one anchored group plus a completely stationary centre core.
     * Only the orbit group rotates about the SVG's exact centre (7, 7).
     * The 14px outline vocabulary is still adapted from chat-demo's
     * IconThinkOutline14.
     */
    function ThinkIcon() {
      return React.createElement(
        'svg',
        { viewBox: '0 0 14 14', fill: 'none', 'aria-hidden': true, focusable: 'false' },
        React.createElement(
          'g',
          { className: 'cm-think-orbits' },
          React.createElement('rect', {
            x: 0,
            y: 0,
            width: 14,
            height: 14,
            fill: 'none',
            stroke: 'none',
            pointerEvents: 'none',
          }),
          React.createElement('ellipse', {
            cx: 7,
            cy: 7,
            rx: 5.9,
            ry: 2.85,
            transform: 'rotate(45 7 7)',
            stroke: 'currentColor',
            strokeWidth: 1.25,
            fill: 'none',
          }),
          React.createElement('ellipse', {
            cx: 7,
            cy: 7,
            rx: 5.9,
            ry: 2.85,
            transform: 'rotate(-45 7 7)',
            stroke: 'currentColor',
            strokeWidth: 1.25,
            fill: 'none',
          }),
        ),
        React.createElement('circle', {
          className: 'cm-think-core',
          cx: 7,
          cy: 7,
          r: 1.15,
          fill: 'currentColor',
        }),
      )
    }

    /**
     * Four projected semicircles share the exact north and south poles.
     * scaleX about (7, 7) changes their longitude without moving either pole.
     * Only two curved longitudes are visible at rest; there is no centre line.
     * Curved strokes fade as they flatten, so no near-zero projection draws
     * a moving bar through the centre during a turn.
     * The outline, equator and stroke widths also remain fixed.
     */
    function GlobeIcon() {
      const meridian = {
        d: 'M 7 0.8 A 6.2 6.2 0 0 1 7 13.2',
        stroke: 'currentColor',
        strokeWidth: 1.25,
        vectorEffect: 'non-scaling-stroke',
        fill: 'none',
      }
      return React.createElement(
        'svg',
        { viewBox: '0 0 14 14', fill: 'none', 'aria-hidden': true, focusable: 'false' },
        React.createElement(
          'g',
          { className: 'cm-globe-meridians' },
          [0, 1, 2, 3].map((index) => React.createElement('path', {
            key: index,
            className: 'cm-globe-meridian cm-globe-meridian-' + index,
            ...meridian,
          })),
        ),
        React.createElement('circle', {
          cx: 7,
          cy: 7,
          r: 6.2,
          stroke: 'currentColor',
          strokeWidth: 1.25,
          fill: 'none',
        }),
        React.createElement('line', {
          x1: 0.8,
          y1: 7,
          x2: 13.2,
          y2: 7,
          stroke: 'currentColor',
          strokeWidth: 1.25,
          strokeLinecap: 'round',
        }),
      )
    }

    /**
     * Own an ephemeral body-level layer rather than a button pseudo-element:
     * a child's z-index cannot escape a composer's overflow or stacking context.
     * Only textContent is written, and no ReactDOM dependency is needed.
     */
    function useBodyTooltip(text) {
      const state = React.useRef({ tip: null, timer: null, anchor: null, muted: false })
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
        const above = rect.top - bubble.height - 8
        const top = Math.max(8, Math.min(
          above >= 8 ? above : rect.bottom + 8,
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
          if (event.pointerType === 'touch' || state.current.muted) return
          hide()
          state.current.anchor = event.currentTarget
          state.current.timer = setTimeout(() => {
            state.current.timer = null
            if (!state.current.anchor?.isConnected || state.current.muted) return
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
          state.current.muted = false
        },
        suppress() {
          state.current.muted = true
          hide()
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
          'data-turn': props.turn === 'turn-on' ? 'on' : props.turn === 'turn-off' ? 'off' : undefined,
          'aria-description': props.tooltip,
          'aria-pressed': props.active,
          onClick: () => {
            tooltip.suppress()
            return props.onClick()
          },
          onPointerEnter: tooltip.enter,
          onPointerDown: tooltip.suppress,
          onPointerLeave: tooltip.leave,
          onBlur: tooltip.blur,
        },
        React.createElement('span', { className: 'chat-mode-icon', key: props.iconKey }, props.icon),
        React.createElement('span', null, props.label),
      )
    }

    /**
     * One-shot direction state machine.
     *
     * `previous` starts at the first value, so the first render (and any plain
     * re-render: theme change, store update, parent render) can never animate.
     * Only off -> on yields 'turn-on' and only on -> off yields 'turn-off'. The
     * marker is cleared after the animation window, which makes it a one-shot
     * marker instead of a looping state; the sequence number keys the icon
     * wrapper so a repeat activation restarts the CSS animation even though the
     * marker value repeats.
     */
    function useTurnAnimation(active, kind, visible) {
      const previous = React.useRef({ active, visible })
      const [motion, setMotion] = React.useState({ turn: null, sequence: 0 })

      React.useLayoutEffect(() => {
        const before = previous.current
        previous.current = { active, visible }
        if (!visible || !before.visible) {
          setMotion((current) => current.turn === null ? current : { ...current, turn: null })
          return
        }
        if (before.active === active) return
        setMotion((current) => ({
          turn: active ? 'turn-on' : 'turn-off',
          sequence: current.sequence + 1,
        }))
      }, [active, visible])

      React.useEffect(() => {
        if (motion.turn === null) return undefined
        // Leave one small grace interval after the 500ms CSS animation.
        const timer = setTimeout(() => setMotion((current) => ({ ...current, turn: null })), 510)
        return () => clearTimeout(timer)
      }, [motion])

      return { turn: motion.turn, iconKey: `${kind}-${motion.sequence}` }
    }

    /** The two toggles, hidden unless this session runs the chat preset. */
    function ChatToggles(props) {
      const preset = useSnapshot(props.presetStore)
      const directory = useSnapshot(props.directoryStore)
      const [web, setWeb] = React.useState(() => {
        const remembered = props.rememberedWeb(props.sessionId)
        return typeof remembered === 'boolean' ? remembered : props.webState.get(props.sessionId) === true
      })
      const [theme, setTheme] = React.useState(() => detectTheme())
      // A ref, not state: it must already be true for a second click in the
      // same tick, and a busy render must never turn the button into a
      // disabled control.
      const inFlight = React.useRef(false)
      const thinkingInFlight = React.useRef(false)

      const effort = directory.current?.reasoningEffort
      const thinking = effort !== undefined && effort !== 'auto' && effort !== 'off'
      const thinkTurn = useTurnAnimation(thinking, 'think', preset === CHAT_PRESET)
      const webTurn = useTurnAnimation(web, 'web', preset === CHAT_PRESET)

      const toggleThinking = React.useCallback(async () => {
        if (thinkingInFlight.current) return
        const current = props.directoryStore.getSnapshot().current
        if (current === null) return
        thinkingInFlight.current = true
        const next = thinking ? 'off' : 'high'
        try {
          await props.select({ provider: current.provider, model: current.model, reasoningEffort: next })
        } catch {
          /* the model seat surfaces its own failure toast */
        } finally {
          thinkingInFlight.current = false
        }
      }, [props, thinking])

      /**
       * Optimistic web toggle.
       *
       * The pressed state flips before the command is sent, so the button never
       * looks stuck behind the command round trip. A failed command rolls the
       * visual state back to the previous value and leaves
       * the remembered value untouched (it is only written on success).
       */
      const toggleWeb = React.useCallback(async () => {
        if (inFlight.current) return
        inFlight.current = true
        const previous = web
        const next = !web
        setWeb(next)
        try {
          await props.runCommand(next ? '/web on' : '/web off')
          props.rememberWeb(props.sessionId, next)
        } catch {
          // Command failures surface in the transcript; the button must not
          // stay stuck in a state the Host rejected.
          setWeb(previous)
        } finally {
          inFlight.current = false
        }
      }, [props, web])

      React.useEffect(() => {
        ensureStyles()
        const sync = () => setTheme(detectTheme())
        sync()
        const observer = new MutationObserver(sync)
        observer.observe(document.documentElement, { attributes: true })
        observer.observe(document.body, { attributes: true })
        return () => observer.disconnect()
      }, [])

      React.useEffect(() => {
        const off = props.subscribeExecuted((sessionId) => {
          if (sessionId !== props.sessionId) return
          setWeb(props.webState.get(sessionId) === true)
        })
        const remembered = props.rememberedWeb(props.sessionId)
        if (typeof remembered === 'boolean') setWeb(remembered)
        return off
      }, [props])

      if (preset !== CHAT_PRESET) return null

      return React.createElement(
        'div',
        { className: 'chat-mode-toggles', 'data-theme': theme },
        React.createElement(Toggle, {
          active: thinking,
          tooltip: label('先思考后回答，解决推理问题', 'Think before answering to solve reasoning tasks'),
          onClick: toggleThinking,
          turn: thinkTurn.turn,
          iconKey: thinkTurn.iconKey,
          className: 'chat-mode-toggle chat-toggle-thinking',
          icon: React.createElement(ThinkIcon, null),
          label: label('深度思考', 'DeepThink'),
        }),
        React.createElement(Toggle, {
          active: web,
          tooltip: label('按需搜索网页', 'Search the web as needed'),
          onClick: toggleWeb,
          turn: webTurn.turn,
          iconKey: webTurn.iconKey,
          className: 'chat-mode-toggle chat-toggle-web',
          icon: React.createElement(GlobeIcon, null),
          label: label('联网搜索', 'Search'),
        }),
      )
    }

    return {
      inject: ['slots', 'sessions', 'modelDirectories', 'remote', 'remote.commands'],
      apply(ctx) {
        const webState = new Map()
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
          webState.set(sessionId, value)
          try {
            window.localStorage.setItem(`chat-mode:web:${sessionId}`, value ? 'on' : 'off')
          } catch { /* private mode */ }
        }

        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'chat-mode-toggles',
          order: 30,
          inject: (sessionId) => {
            const binding = sessions.binding(sessionId)
            const directory = directories.directoryFor(sessionId)
            return {
              sessionId,
              webState,
              directoryStore: directory.store,
              presetStore: binding.session.projections.faceOf('agentPreset'),
              select: (selection) => directory.select(selection),
              runCommand: (line) => remote.commands.execute(sessionId, line, []),
              rememberedWeb,
              rememberWeb,
              subscribeExecuted: (listener) => {
                const handler = (event) => {
                  try {
                    if (!event || event.sessionId === undefined || event.name === undefined) return
                    if (event.name === 'web') {
                      // A typed /web on|off runs on the Host; the receipt is the
                      // only signal the client gets, so mirror it into the cache.
                      const text = typeof event.result?.text === 'string' ? event.result.text : ''
                      const on = /已开启|: on\b|开启/i.test(text)
                      const off = /已关闭|: off\b|关闭/i.test(text)
                      if (on && !off) rememberWeb(event.sessionId, true)
                      else if (off && !on) rememberWeb(event.sessionId, false)
                    }
                    if (event.name === 'web' || event.name === 'chat') listener(event.sessionId)
                  } catch { /* never break other listeners */ }
                }
                return ctx.on('command/executed', handler)
              },
            }
          },
        }, ChatToggles))
      },
    }
  },
})

