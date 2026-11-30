// Extends @tastic/hud's src/__mocks__/rn-skia.ts (Canvas, Path, Skia) with the additional
// primitives GravityWell, the shapes subpath, and the hockey subpath need. Circle/Rect/Line are
// leaves, like Canvas/Path - they render null so a Skia canvas tree never actually mounts DOM under
// jsdom. Group is the odd one out: unlike every other mock here, it must render its own `children`
// through (not null), or the nested per-particle/per-ring/per-wedge Circle/Path calls a test wants
// to assert on would never happen at all.
export const Canvas = jest.fn(() => null)
export const Path = jest.fn(() => null)
export const Circle = jest.fn(() => null)
export const Rect = jest.fn(() => null)
export const Line = jest.fn(() => null)
export const Picture = jest.fn(() => null)
export const Group = jest.fn(({ children }) => children ?? null)

// vec() is a plain data constructor in the real library, not a rendered primitive - mocked as a
// pass-through object (rather than null) so a test can assert on the actual x/y a <Line> received.
export const vec = jest.fn((x: number, y: number) => ({ x, y }))

function makePath() {
  return { addArc: jest.fn() }
}

// PathBuilder.Make()'s real return value is chainable - addArc/close return the same builder,
// .detach() finalizes it into an immutable SkPath. addArc/close below are plain `function`s (not
// arrows) so `this` resolves to whichever builder instance called them, even though the same
// jest.fn is shared by every Make() call - that sharing is deliberate, the same "one shared mock,
// calls accumulate across every instance" convention as Circle/Group above: a test can reach any
// returned builder's own `.addArc.mock.calls` to see every arc ANY component built this render, in
// call order, since they all point at the identical shared function.
const pathBuilderAddArc = jest.fn(function (this: unknown) {
  return this
})
const pathBuilderClose = jest.fn(function (this: unknown) {
  return this
})
// moveTo/lineTo follow addArc's shape: shared, chainable, so a test reads every point any builder
// drew this render off one mock (Portal's vortex arms).
const pathBuilderMoveTo = jest.fn(function (this: unknown) {
  return this
})
const pathBuilderLineTo = jest.fn(function (this: unknown) {
  return this
})
const pathBuilderDetach = jest.fn(() => ({}))

// What a recorded picture holds here (the real SkPicture is opaque): every circle drawn into it, with
// the paint's state copied as it was drawn (as Skia does), so a test can read one paint reused at
// different alphas. The bounds are the rect handed to beginRecording.
export type MockRect = { x: number; y: number; width: number; height: number }
export type MockDrawnCircle = { cx: number; cy: number; r: number; color: string; alpha: number; antiAlias: boolean }
export type MockPicture = { circles: MockDrawnCircle[]; bounds: MockRect | undefined; dispose: jest.Mock }
type MockColor = { css: string; alpha: number }

// setColor takes the color's own alpha, as Skia's does, so setAlphaf after it replaces that alpha.
function makePaint() {
  const state = { color: '', alpha: 1, antiAlias: false }
  return {
    state,
    setAntiAlias: jest.fn((antiAlias: boolean) => {
      state.antiAlias = antiAlias
    }),
    setColor: jest.fn((color: MockColor) => {
      state.color = color.css
      state.alpha = color.alpha
    }),
    setAlphaf: jest.fn((alpha: number) => {
      state.alpha = alpha
    }),
    getAlphaf: jest.fn(() => state.alpha),
    dispose: jest.fn()
  }
}

function makePictureRecorder() {
  const circles: MockDrawnCircle[] = []
  let bounds: MockRect | undefined
  return {
    beginRecording: jest.fn((rect?: MockRect) => {
      bounds = rect
      return {
        drawCircle: jest.fn((cx: number, cy: number, r: number, paint: ReturnType<typeof makePaint>) => {
          circles.push({ cx, cy, r, ...paint.state })
        })
      }
    }),
    finishRecordingAsPicture: jest.fn((): MockPicture => ({ circles, bounds, dispose: jest.fn() })),
    dispose: jest.fn()
  }
}

export const Skia = {
  // Only an rgba() string's alpha matters to a test here; every other color counts as opaque.
  Color: jest.fn((css: string): MockColor => ({ css, alpha: Number(/^rgba\(.*,\s*([\d.]+)\)$/.exec(css)?.[1] ?? 1) })),
  Paint: jest.fn(makePaint),
  PictureRecorder: jest.fn(makePictureRecorder),
  Path: { Make: jest.fn(makePath) },
  PathBuilder: {
    Make: jest.fn(() => ({
      addArc: pathBuilderAddArc,
      close: pathBuilderClose,
      moveTo: pathBuilderMoveTo,
      lineTo: pathBuilderLineTo,
      detach: pathBuilderDetach
    }))
  },
  XYWHRect: jest.fn((x: number, y: number, width: number, height: number) => ({ x, y, width, height }))
}
