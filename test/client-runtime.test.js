import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** Execute the real factory with deterministic hooks, DOM and timers; no runtime dependency is added. */
function harness() {
  let now = 0
  let nextId = 0
  /** @type {Map<number, {at: number, callback: Function}>} */
  const timers = new Map()
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map()
  const clock = {
    setTimeout(callback, delay) {
      const id = ++nextId
      timers.set(id, { at: now + delay, callback })
      return id
    },
    clearTimeout(id) { timers.delete(id) },
    advance(delay) {
      const end = now + delay
      for (;;) {
        const entry = [...timers].sort((a, b) => a[1].at - b[1].at)[0]
        if (!entry || entry[1].at > end) break
        now = entry[1].at
        timers.delete(entry[0])
        entry[1].callback()
      }
      now = end
    },
    get size() { return timers.size },
  }
  function element(tag) {
    /** @type {any} */
    const node = {
      tag, style: {}, attributes: {}, children: [], parent: null, isConnected: false,
      rect: { left: 200, top: 150, bottom: 184, width: 100, height: 34 },
      appendChild(child) {
        child.parent = node
        child.isConnected = true
        node.children.push(child)
      },
      remove() {
        if (node.parent) node.parent.children = node.parent.children.filter((child) => child !== node)
        node.parent = null
        node.isConnected = false
      },
      setAttribute(name, value) { node.attributes[name] = value },
      getBoundingClientRect() {
        return node.className === 'chat-mode-tooltip'
          ? { width: 200, height: 26 } : node.rect
      },
    }
    return node
  }
  const document = {
    body: element('body'), head: element('head'), documentElement: element('html'),
    createElement: element,
    getElementById(id) { return document.head.children.find((node) => node.id === id) ?? null },
  }
  const media = { matches: false, addEventListener() {}, removeEventListener() {} }
  const theme = { reads: 0, observers: new Set(), color: 'rgb(255, 255, 255)', fail: false }
  const window = {
    matchMedia: () => media,
    innerWidth: 640, innerHeight: 480,
    addEventListener(name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name)?.add(callback)
    },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback) },
    dispatch(name) { for (const callback of listeners.get(name) ?? []) callback() },
    __ModuleLoader__: { load: (definition) => { plugin = definition.factory(() => React) } },
  }
  /** @type {any} */
  let current
  /** @type {any} */
  const React = {
    createElement(type, props, ...children) { return { type, props: props ?? {}, children: children.flat(Infinity) } },
    useRef(initial) {
      const index = current.index++
      return current.slots[index] ??= { current: initial }
    },
    useState(initial) {
      const instance = current
      const index = instance.index++
      const slot = instance.slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
      return [slot.value, (next) => {
        const value = typeof next === 'function' ? next(slot.value) : next
        if (!Object.is(value, slot.value)) {
          slot.value = value
          instance.dirty = true
        }
      }]
    },
    useEffect(effect, deps) { queueEffect(effect, deps, 'passive') },
    useLayoutEffect(effect, deps) { queueEffect(effect, deps, 'layout') },
    useCallback(callback, deps) {
      const index = current.index++
      const old = current.slots[index]
      if (!old || changed(old.deps, deps)) current.slots[index] = { value: callback, deps }
      return current.slots[index].value
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const [, update] = React.useState(0)
      React.useEffect(() => subscribe(() => update((count) => count + 1)), [subscribe])
      return getSnapshot()
    },
  }
  const changed = (before, after) => !before || before.length !== after.length
    || after.some((value, index) => !Object.is(value, before[index]))
  function queueEffect(effect, deps, phase) {
    const index = current.index++
    const slot = current.slots[index] ??= {}
    if (changed(slot.deps, deps)) {
      slot.deps = deps
      current[phase].push(() => {
        slot.cleanup?.()
        slot.cleanup = effect()
      })
    }
  }
  function mount(component, ...initialArgs) {
    /** @type {any} */
    const instance = { slots: [], index: 0, layout: [], passive: [], dirty: false }
    let args = initialArgs
    /** @type {any} */
    let output
    const view = {
      render(...nextArgs) {
        if (nextArgs.length) args = nextArgs
        for (let attempt = 0; attempt < 25; attempt++) {
          instance.index = 0
          instance.dirty = false
          current = instance
          output = component(...args)
          current = null
          for (const phase of ['layout', 'passive']) {
            const effects = instance[phase].splice(0)
            for (const effect of effects) effect()
          }
          if (!instance.dirty) return output
        }
        throw new Error('render did not settle')
      },
      get value() { return output },
      unmount() { for (const slot of instance.slots) slot.cleanup?.() },
    }
    view.render()
    return view
  }
  /** @type {any} */
  let api
  /** @type {any} */
  let plugin
  // Expose closure-local helpers only in the VM copy, leaving the shipped script classic and private.
  const marker = '    return {\n      inject:'
  assert.equal(source.split(marker).length, 2)
  const instrumented = source.replace(marker,
    '    capture({ useIconMotion, THINK_TRACKS, GLOBE_TRACKS, useBodyTooltip, ChatToggles, Toggle, ThinkIcon, GlobeIcon });\n' + marker)
  runInNewContext(instrumented, {
    window, document, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    getComputedStyle: () => {
      theme.reads++
      if (theme.fail) throw new Error('style unavailable')
      return { backgroundColor: theme.color }
    },
    MutationObserver: class {
      observe() { theme.observers.add(this) }
      disconnect() { theme.observers.delete(this) }
    },
    navigator: { language: 'zh-CN' },
    capture: (value) => { api = value },
  })
  return {
    api, mount, clock, document, window, media, plugin, theme,
    tips: () => document.body.children.filter((node) => node.className === 'chat-mode-tooltip'),
    listenerCount: () => [...listeners.values()].reduce((count, set) => count + set.size, 0),
  }
}

function store(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    get listenerCount() { return listeners.size },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    set(value) { snapshot = value; for (const listener of listeners) listener() },
  }
}

/** @param {() => boolean | undefined} [rememberedWeb] */
function fixture(rememberedWeb = () => undefined) {
  const { h: runtime, open, receipt } = installedClient()
  /** @type {any[]} */
  const commands = []
  /** @type {any[]} */
  const selections = []
  const presetStore = store('chat-mode')
  const directoryStore = store({ current: { provider: 'provider', model: 'model', reasoningEffort: 'off' } })
  const props = {
    ...open('session').props, presetStore, directoryStore,
    rememberedWeb,
    select(selection) { selections.push(selection); directoryStore.set({ current: selection }) },
    runCommand(line) {
      return new Promise((resolve, reject) => commands.push({ line, resolve, reject }))
    },
  }
  const view = runtime.mount(runtime.api.ChatToggles, props)
  return { ...runtime, view, props, commands, selections, receipt }
}

for (const name of ['THINK_TRACKS', 'GLOBE_TRACKS']) {
  test(name + ' skips initial mount, reverses existing timelines and respects reduced motion', () => {
    const h = harness()
    const tracks = h.api[name]
    const view = h.mount(h.api.useIconMotion, true, tracks)
    /** @type {any[]} */
    const animations = []
    const children = tracks.map(() => ({
      animate(frames, duration) {
        const animation = {
          frames, duration, currentTime: 0, reverseCount: 0, cancelled: false,
          reverse() { this.reverseCount++ }, cancel() { this.cancelled = true },
        }
        animations.push(animation)
        return animation
      },
    }))
    view.value.current = { children }
    view.render(true, tracks)
    assert.equal(animations.length, 0)
    view.render(false, tracks)
    assert.equal(animations.length, 3)
    for (const a of animations) {
      assert.equal(a.duration, 420)
      assert.equal(a.currentTime, 420)
      assert.equal(a.reverseCount, 1)
      a.currentTime = 150
    }
    view.render(true, tracks)
    view.render(true, tracks)
    assert.equal(animations.length, 3)
    for (const a of animations) {
      assert.equal(a.currentTime, 150)
      assert.equal(a.reverseCount, 2)
    }
    view.unmount()
    assert.ok(animations.every(a => a.cancelled))
    h.media.matches = true
    const reduced = h.mount(h.api.useIconMotion, false, tracks)
    reduced.value.current = { children }
    reduced.render(true, tracks)
    assert.equal(animations.length, 3)
    reduced.unmount()
  })
}

test('tooltip waits 220ms, lives under body and survives rerenders and dismisses on blur', () => {
  const h = harness()
  const anchor = h.document.createElement('button')
  h.document.body.appendChild(anchor)
  const view = h.mount(h.api.useBodyTooltip, '<b>literal tooltip</b>')
  const event = { currentTarget: anchor, pointerType: 'mouse' }
  view.value.enter(event)
  h.clock.advance(219)
  assert.equal(h.tips().length, 0)
  h.clock.advance(1)
  assert.equal(h.tips().length, 1)
  const tip = h.tips()[0]
  assert.equal(tip.parent, h.document.body)
  assert.equal(tip.textContent, '<b>literal tooltip</b>')
  assert.equal(tip.attributes.role, 'tooltip')
  assert.equal(tip.attributes['data-visible'], 'true')
  assert.equal(tip.style.left, '150px')
  assert.equal(tip.style.top, '120px')
  view.render()
  assert.equal(h.tips()[0], tip, 'an unrelated render must not replace or hide a visible tooltip')
  view.value.blur()
  assert.equal(h.tips().length, 0)
  view.value.leave()
  view.value.enter(event)
  h.clock.advance(220)
  assert.equal(h.tips().length, 1)
  view.unmount()
  assert.equal(h.tips().length, 0)
  assert.equal(h.listenerCount(), 0)
  assert.equal(h.clock.size, 0)
})

test('tooltip cancels pending hover, ignores touch, clamps to viewport and cleans up on scroll/unmount', () => {
  const h = harness()
  const anchor = h.document.createElement('button')
  anchor.rect = { left: 0, top: 0, bottom: 34, width: 100, height: 34 }
  h.document.body.appendChild(anchor)
  const event = { currentTarget: anchor, pointerType: 'mouse' }
  const view = h.mount(h.api.useBodyTooltip, 'tooltip')
  view.value.enter({ ...event, pointerType: 'touch' })
  h.clock.advance(220)
  assert.equal(h.tips().length, 0)
  view.value.enter(event)
  view.value.leave()
  h.clock.advance(220)
  assert.equal(h.tips().length, 0)
  view.value.enter(event)
  h.clock.advance(220)
  assert.equal(h.tips()[0].style.left, '8px')
  assert.equal(h.tips()[0].style.top, '38px', 'flip below if there is no room above')
  anchor.rect.left = 620
  h.window.dispatch('resize')
  assert.equal(h.tips()[0].style.left, '432px')
  h.window.dispatch('scroll')
  assert.equal(h.tips().length, 0)
  view.value.enter(event)
  view.unmount()
  h.clock.advance(1000)
  assert.equal(h.tips().length, 0)
  assert.equal(h.listenerCount(), 0)
})

test('fixed 45° ellipses compress 100ms apart and the centre pulses independently', () => {
  const h = harness()
  const [a, b, core] = h.api.THINK_TRACKS
  const icon = h.mount(h.api.ThinkIcon, { active: false })
  const [first, second, dot] = icon.value.children
  assert.equal(icon.value.props.viewBox, '0 0 14 14')
  assert.equal(first.props.transform, 'rotate(45 7 7)')
  assert.equal(second.props.transform, 'rotate(-45 7 7)')
  for (const orbit of [first, second]) {
    assert.deepEqual([orbit.props.cx, orbit.props.cy, orbit.props.rx, orbit.props.ry], [7, 7, 7.16, 3.36])
    assert.ok(Math.hypot(orbit.props.rx, orbit.props.ry) / Math.SQRT2 + 1.22 / 2 < 7)
  }
  assert.equal(dot.props.r, 1.05)
  const min = (track, key) => track.reduce((best, frame) => parseFloat(frame[key]) < parseFloat(best[key]) ? frame : best)
  assert.equal(min(a, 'ry').ry, '1.73px')
  assert.equal(min(b, 'ry').ry, '1.73px')
  assert.equal(Math.round(420 * (min(b, 'ry').offset - min(a, 'ry').offset)), 100)
  assert.equal(min(core, 'r').r, '0.53px')
  for (const [i, node] of icon.render({ active: true }).children.entries()) {
    const key = i === 2 ? 'r' : 'ry'
    assert.equal(node.props[key] + 'px', h.api.THINK_TRACKS[i].at(-1)[key])
  }
  icon.unmount()
})

test('three opaque meridians cross the globe without moving the poles, rim or equator', () => {
  const h = harness()
  const icon = h.mount(h.api.GlobeIcon, { active: false })
  const [a, b, c, ring, equator] = icon.value.children
  assert.equal(ring.props.r, 5.96)
  assert.deepEqual([equator.props.x1, equator.props.y1, equator.props.x2, equator.props.y2], [1.04, 7, 12.96, 7])
  const end = icon.render({ active: true }).children
  assert.equal(b.props.d, end[0].props.d)
  assert.equal(c.props.d, end[1].props.d)
  for (const [index, node] of [a, b, c].entries()) {
    const track = h.api.GLOBE_TRACKS[index]
    assert.equal(track[0].d, `path("${node.props.d}")`)
    assert.equal(track.at(-1).d, `path("${end[index].props.d}")`)
    for (const frame of track) {
      assert.equal(frame.opacity, undefined)
      assert.match(frame.d, /^path\("M7 1\.04 C.* 7 12\.96"\)$/)
      if (frame.offset === 0.5 && index === 1) {
        const coords = frame.d.match(/[\d.]+/g).map(Number)
        assert.ok(coords.every((n, i) => i % 2 === 1 || n === 7))
      }
    }
    assert.ok(track.some(frame => frame.offset === 0.5))
  }
  icon.unmount()
})

test('web clicks are optimistic, session-locked, recover after failure and remember only success', async () => {
  const h = fixture()
  const web = () => h.view.value.children[1].props
  const initial = web()
  const first = initial.onClick()
  initial.onClick()
  h.view.render()
  assert.equal(web().active, true)
  assert.equal(h.commands.length, 1)
  assert.equal(h.commands[0].line, '/web on')
  assert.equal(web().disabled, undefined)
  assert.equal(h.props.webState.size, 0)
  h.commands[0].reject(new Error('command failed'))
  await first
  h.view.render()
  assert.equal(web().active, false)
  assert.equal(h.props.webState.size, 0)
  const second = web().onClick()
  h.commands[1].resolve({ ok: true, value: { result: { kind: 'success', text: '联网已开启：' } } })
  await second
  h.view.render()
  assert.equal(web().active, true)
  assert.equal(h.props.webState.get('session'), true)
  h.view.unmount()
  assert.equal(h.clock.size, 0)
})

test('remembered selection is present on the first render without an activation animation', () => {
  const h = fixture(() => true)
  const button = h.view.value.children[1].props
  assert.equal(button.active, true)
  h.view.render()
  assert.equal(h.view.value.children[1].props.active, true)
  h.view.unmount()
})

test('thinking uses an internal ref lock and unlocks after model selection failure', async () => {
  const h = fixture()
  /** @type {any[]} */
  const requests = []
  h.props.select = (selection) => new Promise((resolve, reject) => requests.push({ selection, resolve, reject }))
  h.view.render()
  const click = h.view.value.children[0].props.onClick
  const pending = click()
  click()
  assert.equal(requests.length, 1)
  requests[0].reject(new Error('selection failed'))
  await pending
  const retry = click()
  assert.equal(requests.length, 2)
  requests[1].resolve()
  await retry
  h.view.unmount()
})

test('thinking follows a pending selection immediately and rolls back when it clears', () => {
  const h = fixture()
  const current = { provider: 'provider', model: 'model', reasoningEffort: 'off' }
  const pending = { ...current, reasoningEffort: 'high' }
  const active = () => h.view.render().children[0].props.active
  assert.equal(active(), false)
  h.props.directoryStore.set({ current, pending })
  assert.equal(active(), true)
  h.props.directoryStore.set({ current, pending: null })
  assert.equal(active(), false)
  h.props.directoryStore.set({ current: pending, pending: current })
  assert.equal(active(), false)
  h.props.directoryStore.set({ current: pending })
  assert.equal(active(), true)
  h.view.unmount()
})

test('model and command updates still synchronize, while non-Chat presets render nothing', async () => {
  const h = fixture()
  await h.view.value.children[0].props.onClick()
  h.view.render()
  assert.equal(h.selections[0].provider, 'provider')
  assert.equal(h.selections[0].model, 'model')
  assert.equal(h.selections[0].reasoningEffort, 'high')
  assert.equal(h.view.value.children[0].props.active, true)
  h.props.directoryStore.set({ current: { provider: 'provider', model: 'model', reasoningEffort: 'off' } })
  h.receipt('other-session', 'web', webOn)
  h.view.render()
  assert.equal(h.view.value.children[0].props.active, false)
  assert.equal(h.view.value.children[1].props.active, false)
  h.receipt('session', 'web', webOn)
  h.view.render()
  assert.equal(h.view.value.children[1].props.active, true)
  h.props.presetStore.set('standard')
  h.view.render()
  assert.equal(h.view.value, null)
  h.props.presetStore.set('chat-mode')
  const restored = h.view.render()
  assert.ok(restored)
  assert.equal(restored.children[1].props.active, true)
  assert.equal(h.document.head.children.length, 1, 'stylesheet is installed once')
  h.view.unmount()
})

test('inactive presets do not probe layout, touch storage, observe themes or subscribe to the model', () => {
  const { h, session, receipt } = installedClient()
  const { presetStore, directoryStore } = session.props
  let reads = 0
  let subscriptions = 0
  const subscribe = session.props.subscribeWeb
  session.props.subscribeWeb = (...args) => {
    subscriptions++
    const unsubscribe = subscribe(...args)
    return () => { subscriptions--; unsubscribe() }
  }
  session.props.rememberedWeb = () => { reads++; return false }
  presetStore.set('standard')
  const view = h.mount(session.type, session.props)
  assert.equal(view.value, null)
  assert.equal(reads, 0)
  assert.equal(subscriptions, 0)
  assert.equal(h.theme.reads, 0)
  assert.equal(h.document.head.children.length, 0)
  assert.equal(h.theme.observers.size, 0)
  assert.equal(directoryStore.listenerCount, 0)
  receipt('a', 'web', webOn)
  h.theme.color = 'rgb(20, 20, 20)'
  presetStore.set('chat-mode')
  const active = view.render()
  assert.equal(active.props['data-theme'], 'dark')
  assert.equal(active.children[1].props.active, true)
  assert.equal(h.theme.reads, 1)
  assert.equal(subscriptions, 1)
  assert.equal(h.theme.observers.size, 1)
  assert.equal(directoryStore.listenerCount, 1)
  presetStore.set('ptc')
  assert.equal(view.render(), null)
  assert.equal(h.theme.observers.size, 0)
  assert.equal(directoryStore.listenerCount, 0)
  assert.equal(subscriptions, 0)
  view.unmount()
})

test('the first frame after a preset switch already has the latest Search value', () => {
  const { h, session, receipt } = installedClient()
  const frames = []
  const view = h.mount(() => {
    const output = session.type(session.props)
    if (output) frames.push(output.children[1].props.active)
    return output
  })
  session.props.presetStore.set('standard')
  view.render()
  frames.length = 0
  receipt('a', 'web', webOn)
  session.props.presetStore.set('chat-mode')
  view.render()
  assert.equal(frames[0], true, 'a correction in a later frame would trigger a false toggle animation')
  view.unmount()
})

test('a failed theme read never leaves a probe element under body', () => {
  const { h, session } = installedClient()
  h.theme.fail = true
  const view = h.mount(session.type, session.props)
  assert.equal(view.value.props['data-theme'], 'light')
  assert.equal(h.document.body.children.length, 0)
  view.unmount()
})

test('hover tooltip remains anchored across clicks and asynchronous rejection', async () => {
  const h = fixture()
  const toggle = h.mount(h.api.Toggle, h.view.value.children[1].props)
  const anchor = h.document.createElement('button')
  h.document.body.appendChild(anchor)
  const event = { currentTarget: anchor, pointerType: 'mouse' }
  toggle.value.props.onPointerEnter(event)
  h.clock.advance(220)
  assert.equal(h.tips().length, 1)
  const pending = toggle.value.props.onClick()
  const tip = h.tips()[0]
  h.commands[0].reject(new Error('command failed'))
  await pending
  h.view.render()
  toggle.render(h.view.value.children[1].props)
  assert.equal(h.tips()[0], tip)
  toggle.value.props.onPointerLeave()
  assert.equal(h.tips().length, 0)
  toggle.unmount()
  h.view.unmount()
})

test('a parent rerender cannot revert a pending web click, and error receipts roll it back', async () => {
  const h = fixture(() => false)
  for (const failure of [{ ok: false }, { ok: true }, { ok: true, value: { result: { kind: 'error' } } }]) {
    const pending = h.view.value.children[1].props.onClick()
    h.view.render({ ...h.props })
    assert.equal(h.view.value.children[1].props.active, true)
    h.commands.at(-1).resolve(failure)
    await pending
    h.view.render()
    assert.equal(h.view.value.children[1].props.active, false)
    assert.equal(h.props.webState.size, 0)
  }
  h.view.unmount()
})

/** @param {{ mode: string }} [address] */
function installedClient(address) {
  const h = harness()
  const preset = store('chat-mode')
  const directory = store({ current: { provider: 'provider', model: 'model', reasoningEffort: 'off' } })
  const selections = []
  const requests = []
  const services = {
    sessions: {
      subagentAddress: address ? () => address : undefined,
      binding: () => ({ session: { projections: { faceOf: name => name === 'agentPreset' ? preset : undefined } } }),
    },
    modelDirectories: { directoryFor: () => ({ store: directory, select: value => selections.push(value) }) },
    remote: { commands: { execute: () => new Promise(resolve => requests.push(resolve)) } },
  }
  /** @type {any} */
  let slot
  /** @type {any} */
  let component
  /** @type {any} */
  let receipt
  h.plugin.apply({
    get: name => services[name],
    slots: { inject: (_, install) => install(), register: (s, c) => { slot = s; component = c } },
    on(name, handler) { assert.equal(name, 'command/executed'); receipt = handler; return () => {} },
  })
  assert.equal(slot.name, 'conversation.input.left')
  const open = id => component(slot.inject(id))
  const session = open('a')
  assert.equal(session.props.key, 'a')
  assert.notEqual(component(slot.inject('b')).props.key, session.props.key)
  return { h, session, open, selections, requests, receipt: (...args) => receipt(...args) }
}

const webOn = { kind: 'success', text: '联网已开启：本会话可以使用搜索。' }
const webOff = { kind: 'success', text: '联网已关闭：不再提供搜索。' }

test('switching A → B → A keeps one pending search click per session and rolls back on failure', async () => {
  const { h, open, requests } = installedClient()
  const mount = id => {
    const session = open(id)
    return h.mount(session.type, session.props)
  }
  const first = mount('a')
  const a = first.value.children[1].props.onClick()
  first.unmount()
  const other = mount('b')
  assert.equal(other.value.children[1].props.active, false)
  const b = other.value.children[1].props.onClick()
  other.unmount()
  const back = mount('a')
  assert.equal(back.value.children[1].props.active, true)
  back.value.children[1].props.onClick()
  assert.equal(requests.length, 2)
  requests[1]({ ok: true, value: { result: webOn } })
  await b
  requests[0]({ ok: false })
  await a
  assert.equal(back.render().children[1].props.active, false)
  back.unmount()
  const restored = mount('b')
  assert.equal(restored.value.children[1].props.active, true)
  restored.unmount()
})

test('typed confirmation frees the button; stale completion cannot roll back or unlock its successor', async () => {
  for (const late of [{ ok: false }, { ok: true, value: { result: webOff } }]) {
    const { h, session, receipt, requests } = installedClient()
    const view = h.mount(session.type, session.props)
    const button = () => view.render().children[1].props
    const first = button().onClick()
    receipt('a', 'web', webOff)
    const second = button().onClick()
    assert.equal(requests.length, 2)
    requests[0](late)
    await first
    assert.equal(button().active, true)
    button().onClick()
    assert.equal(requests.length, 2)
    requests[1]({ ok: true, value: { result: webOn } })
    await second
    assert.equal(button().active, true)
    view.unmount()
  }
})

test('a receipt between render and subscription is visible without another command', () => {
  const { h, session, receipt, requests } = installedClient()
  let initial = true
  const view = h.mount(() => {
    const output = session.type(session.props)
    if (initial) {
      initial = false
      receipt('a', 'web', webOn)
    }
    return output
  })
  assert.equal(view.value.children[1].props.active, true)
  assert.equal(requests.length, 0)
  view.unmount()
})

test('the web cache stays bounded and restores evicted confirmations without sending commands', () => {
  const { h, session, open, receipt, requests } = installedClient()
  const storage = new Map()
  Object.assign(h.window, {
    localStorage: { getItem: id => storage.get(id), setItem: (id, value) => storage.set(id, value) },
  })
  receipt('a', 'web', webOn)
  for (let i = 0; i < 2000; i++) receipt('other-' + i, 'web', webOff)
  assert.ok(session.props.webState.size < 2000, 'inactive sessions must not accumulate forever')
  assert.equal(session.props.pendingWeb.size, 0)
  assert.equal(session.props.webState.has('a'), false)
  const back = open('a')
  const view = h.mount(back.type, back.props)
  assert.equal(view.value.children[1].props.active, true)
  assert.equal(requests.length, 0)
  view.unmount()
})

test('without storage, a pending click retains its rollback value through cache churn', async () => {
  const { h, session, receipt, requests } = installedClient()
  receipt('a', 'web', webOn)
  const first = h.mount(session.type, session.props)
  const pending = first.value.children[1].props.onClick()
  first.unmount()
  for (let i = 0; i < 1000; i++) receipt('other-' + i, 'web', webOff)
  requests[0]({ ok: false })
  await pending
  const back = h.mount(session.type, session.props)
  assert.equal(back.value.children[1].props.active, true)
  assert.equal(requests.length, 1)
  back.unmount()
})

test('a stale button click after leaving Chat cannot change the model or send a command', async () => {
  const h = fixture()
  const [think, web] = h.view.value.children
  h.props.presetStore.set('standard')
  await think.props.onClick()
  web.props.onClick()
  assert.equal(h.commands.length, 0)
  assert.equal(h.selections.length, 0)
  h.view.unmount()
})

test('typed commands use the host’s positional receipt, ignore help and errors, and stay session-scoped', () => {
  const { h, session, receipt } = installedClient()
  const view = h.mount(session.type, session.props)
  const selected = () => view.render().children[1].props.active
  receipt('b', 'web', { kind: 'success', text: '联网已开启：本轮起' })
  assert.equal(selected(), false)
  receipt('a', 'web', { kind: 'success', text: '联网已开启：本轮起' })
  assert.equal(selected(), true)
  receipt('a', 'chat', { kind: 'success', text: '/web on|off 开关联网' })
  receipt('a', 'web', { kind: 'error', text: '联网已关闭：' })
  assert.equal(selected(), true)
  receipt('a', 'chat', { kind: 'success', text: '会话状态：tone=web-tone  temp=1  web=off  thinking=high' })
  assert.equal(selected(), false)
  view.unmount()
})

test('rc.4 captures receipts without a mounted composer and ignores superseded clicks after remount', async () => {
  const { h, session, receipt, requests } = installedClient()
  const mount = () => h.mount(session.type, session.props)
  receipt('a', 'web', { kind: 'success', text: '联网已开启：本轮起' })
  const first = mount()
  assert.equal(first.value.children[1].props.active, true)
  const pending = first.value.children[1].props.onClick()
  first.unmount()
  receipt('a', 'chat', { kind: 'success', text: '会话状态：tone=web  temp=1  web=on  thinking=high' })
  requests[0]({ ok: true, value: { result: { kind: 'success', text: '联网已关闭：' } } })
  await pending
  const second = mount()
  assert.equal(second.value.children[1].props.active, true)
  second.unmount()
})

test('web clicks follow the confirmed status, not usage text or the requested value', async () => {
  const h = fixture()
  for (const text of ['用法：/web on|off', '联网已关闭：']) {
    const pending = h.view.value.children[1].props.onClick()
    h.commands.at(-1).resolve({ ok: true, value: { result: { kind: 'success', text } } })
    await pending
    assert.equal(h.view.render().children[1].props.active, false)
  }
  h.view.unmount()
})

test('rc.4 model toggle follows the host subagent selection guard', async () => {
  for (const mode of ['continuable', 'readonly']) {
    const { h, session, selections } = installedClient({ mode })
    const view = h.mount(session.type, session.props)
    const button = view.value.children[0].props
    assert.equal(button.unavailable, mode !== 'continuable')
    await button.onClick()
    assert.equal(selections.length, mode === 'continuable' ? 1 : 0)
    view.unmount()
  }
})

test('auto follows the model default and is not itself an enabled effort', () => {
  const h = fixture()
  const current = { provider: 'provider', model: 'model', reasoningEffort: 'auto' }
  for (const defaultEffort of ['high', 'auto']) {
    const reasoning = { defaultEffort, efforts: [{ id: 'off' }, { id: defaultEffort }] }
    h.props.directoryStore.set({ current, groups: [{ id: current.provider, models: [{ id: current.model, reasoning }] }] })
    const button = h.view.render().children[0].props
    assert.equal(button.active, defaultEffort === 'high')
    assert.equal(button.unavailable, defaultEffort === 'auto')
  }
  h.view.unmount()
})

test('rc.2 matches the exact directory route and only submits supported efforts', async () => {
  const h = fixture()
  const current = { provider: 'provider', model: 'model' }
  const group = (id, levels, defaultEffort) => ({
    id, models: [{ id: 'model', reasoning: { defaultEffort, efforts: levels.map(id => ({ id, name: id })) } }],
  })
  const groups = [group('other', ['off', 'high'], 'off'), group('provider', ['off', 'low'], 'low')]
  const button = () => h.view.render().children[0].props
  h.props.directoryStore.set({ current, groups })
  assert.equal(button().active, true)
  await button().onClick()
  assert.equal(h.selections.at(-1).reasoningEffort, 'off')
  h.props.directoryStore.set({ current: { ...current, reasoningEffort: 'off' }, groups })
  await button().onClick()
  assert.equal(h.selections.at(-1).reasoningEffort, 'low')
  for (const levels of [['off'], ['high'], []]) {
    h.props.directoryStore.set({ current, groups: [group('provider', levels, levels[0])] })
    assert.equal(button().unavailable, true)
    await button().onClick()
    assert.equal(h.selections.length, 2)
  }
  h.view.unmount()
})

test('rc.2 waits for the catalog to confirm the selected route before sending an effort', async () => {
  const h = fixture()
  const { current } = h.props.directoryStore.getSnapshot()
  const groups = [{ id: current.provider, models: [{ id: current.model, reasoning: { efforts: [{ id: 'high' }, { id: 'off' }] } }] }]
  for (const snapshot of [{ groups, routable: null }, { groups: [], routable: false }, { groups: [] }]) {
    h.props.directoryStore.set({ ...snapshot, current })
    const button = h.view.render().children[0].props
    assert.equal(button.unavailable, true)
    await button.onClick()
  }
  assert.equal(h.selections.length, 0)
  h.props.directoryStore.set({ groups, current, routable: true })
  await h.view.render().children[0].props.onClick()
  assert.equal(h.selections[0].reasoningEffort, 'high')
  h.view.unmount()
})

test('DeepSeek starts off before the first choice, then follows the model default on auto', () => {
  const h = fixture()
  const current = { provider: 'deepseek-account', model: 'flash' }
  const reasoning = { defaultEffort: 'high', efforts: [{ id: 'high' }, { id: 'off' }] }
  const groups = [{ id: current.provider, models: [{ id: current.model, reasoning }] }]
  h.props.directoryStore.set({ current, groups })
  const button = (fresh) => h.view.render({ ...h.props, isUnselected: () => fresh }).children[0].props
  assert.equal(button(true).active, false)
  assert.equal(button(false).active, true)
  h.view.unmount()
})

test('a click before the next render respects an external pending model selection', async () => {
  const h = fixture()
  const click = h.view.value.children[0].props.onClick
  const current = h.props.directoryStore.getSnapshot().current
  h.props.directoryStore.set({ current, pending: { ...current, reasoningEffort: 'high' } })
  await click()
  assert.equal(h.selections.length, 0)
  h.view.unmount()
})

test('newer typed status wins over both late success and failure of a web click', async () => {
  for (const succeeds of [false, true]) {
    const h = fixture()
    const pending = h.view.value.children[1].props.onClick()
    const confirmed = !succeeds
    h.receipt('session', 'web', confirmed ? webOn : webOff)
    if (succeeds) h.commands[0].resolve({ ok: true, value: { result: webOn } })
    else h.commands[0].reject(new Error('late failure'))
    await pending
    assert.equal(h.view.render().children[1].props.active, confirmed)
    assert.equal(h.props.webState.get('session'), confirmed)
    h.view.unmount()
  }
})
