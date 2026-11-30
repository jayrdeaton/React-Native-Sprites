import { Circle, Group, Picture, Skia } from '@shopify/react-native-skia'
import { render } from '@testing-library/react'
import type { SharedValue } from 'react-native-reanimated'

import type { MockPicture } from '../../__mocks__/rn-skia'
import { gravityParticleAngleRad, gravityParticleDotRadius, gravityParticleOpacity, gravityParticlePhase, gravityParticleRadius, gravityParticleSizeScale } from '../../gravity/gravityParticleMath'
import { GravityWell, type GravityWellProps } from '../../gravity/GravityWell'

// Mirrors @tastic/hud's TriggerGauge.test.tsx pattern: Skia primitives are mocked as jest.fn (see
// src/__mocks__/rn-skia.ts), so assertions read call *props* off Circle.mock.calls/Picture.mock.calls
// rather than inspecting any rendered DOM (they render null/passthrough, never real nodes). The mocked
// recorder keeps every circle drawn into a picture, so the particles are read off the Picture's own
// `picture`. react-native-reanimated's own mock (src/__mocks__/react-native-reanimated.ts) evaluates
// useDerivedValue synchronously and returns a plain `{ value: <computed> }` object, matching
// Hangman's existing mock convention - so that picture can be read via `.value` directly, no
// act()/waitFor needed.

// A hand-rolled SharedValue stand-in - GravityWellProps only ever needs the `.value` shape here, so
// there's no need to route test fixtures through the mocked `useSharedValue` at all.
function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>
}

const DEFAULT_PARTICLE_COUNT = 14

const defaults: GravityWellProps = {
  x: shared(100),
  y: shared(100),
  holeRadius: shared(50),
  attracting: shared(true),
  progress: shared(0.3),
  foreground: shared('#f04')
}

function renderWell(props: Partial<GravityWellProps> = {}) {
  return render(<GravityWell {...defaults} {...props} />)
}

const mock = (component: unknown) => component as jest.Mock

function circleCalls() {
  return mock(Circle).mock.calls
}

// The particles of the last well rendered.
function particlesPicture(): MockPicture {
  return mock(Picture).mock.calls[mock(Picture).mock.calls.length - 1][0].picture.value
}

function renderParticles(props: Partial<GravityWellProps> = {}) {
  renderWell(props)
  return particlesPicture().circles
}

// Every prop the canvas would have to read off the UI thread when it re-records.
function animatedPropCount() {
  const calls = [Circle, Group, Picture].flatMap((component) => mock(component).mock.calls)
  return calls.flatMap(([props]) => Object.entries(props)).filter(([key, value]) => key !== 'children' && typeof value === 'object' && value !== null && 'value' in value).length
}

describe('GravityWell', () => {
  describe('default render (particleCount omitted)', () => {
    it('draws one Picture of exactly 14 particles plus 1 hole-fill Circle, and no outline Circle', () => {
      renderWell()

      expect(circleCalls().length).toBe(1)
      expect(mock(Picture).mock.calls.length).toBe(1)
      expect(mock(Group).mock.calls.length).toBe(1)
      expect(particlesPicture().circles.length).toBe(DEFAULT_PARTICLE_COUNT)
    })

    it('draws the count of particles a custom particleCount asks for, not the default', () => {
      expect(renderParticles({ particleCount: 6 }).length).toBe(6)
      expect(renderParticles({ particleCount: 0 })).toEqual([])
    })
  })

  // Each animated prop is a read the JS thread waits on every time a host's canvas re-records (see
  // useGravityParticles), so the count is the hole's own plus one picture, however many particles.
  describe('animated values', () => {
    it('is the hole fill (x, y, radius, color) plus one picture', () => {
      renderWell()

      expect(animatedPropCount()).toBe(5)
    })

    it('does not grow with the particle count', () => {
      renderWell({ particleCount: 100 })

      expect(animatedPropCount()).toBe(5)
    })
  })

  describe('particles', () => {
    it('places, sizes and fades each one by the shared particle math, in the foreground color', () => {
      const particles = renderParticles()

      particles.forEach((particle, index) => {
        const phase = gravityParticlePhase(0.3, index, DEFAULT_PARTICLE_COUNT)
        const orbitRadius = gravityParticleRadius(phase, 0, 50, true)
        const angle = gravityParticleAngleRad(index)
        expect(particle.cx).toBeCloseTo(100 + Math.cos(angle) * orbitRadius, 10)
        expect(particle.cy).toBeCloseTo(100 + Math.sin(angle) * orbitRadius, 10)
        expect(particle.r).toBeCloseTo(gravityParticleDotRadius(orbitRadius, 50, 0.75, 3), 10)
        expect(particle.alpha).toBeCloseTo(gravityParticleOpacity(phase), 10)
        expect(particle.color).toBe('#f04')
        expect(particle.antiAlias).toBe(true)
      })
      // Some particles of 14 are always mid-fade, so the one shared paint's alpha is set per particle.
      expect(new Set(particles.map((particle) => particle.alpha)).size).toBeGreaterThan(1)
    })

    it("multiplies a particle's fade by the foreground color's own alpha", () => {
      const particles = renderParticles({ foreground: shared('rgba(255, 0, 68, 0.5)') })

      particles.forEach((particle, index) => {
        expect(particle.alpha).toBeCloseTo(0.5 * gravityParticleOpacity(gravityParticlePhase(0.3, index, DEFAULT_PARTICLE_COUNT)), 10)
      })
    })

    it('sizes dots between minDotRadius and maxDotRadius', () => {
      const particles = renderParticles({ minDotRadius: 2, maxDotRadius: 10 })

      particles.forEach((particle, index) => {
        const orbitRadius = gravityParticleRadius(gravityParticlePhase(0.3, index, DEFAULT_PARTICLE_COUNT), 0, 50, true)
        expect(particle.r).toBeCloseTo(gravityParticleDotRadius(orbitRadius, 50, 2, 10), 10)
      })
    })
  })

  describe('the recorded picture', () => {
    it.each([
      ['a well on the canvas', {}],
      ['a well left of and above its origin', { x: shared(-300), y: shared(-200) }],
      ['big dots', { minDotRadius: 12, maxDotRadius: 4 }],
      ['a closed hole', { holeRadius: shared(0) }]
    ])('has bounds that hold every dot: %s', (_name, props: Partial<GravityWellProps>) => {
      renderWell(props)

      const { bounds, circles } = particlesPicture()
      if (!bounds) throw new Error('recorded without bounds')
      circles.forEach(({ cx, cy, r }) => {
        expect(cx - r).toBeGreaterThan(bounds.x)
        expect(cy - r).toBeGreaterThan(bounds.y)
        expect(cx + r).toBeLessThan(bounds.x + bounds.width)
        expect(cy + r).toBeLessThan(bounds.y + bounds.height)
      })
    })

    // On the web the recorder and paint are WASM objects that leak a frame at a time otherwise; a
    // disposed picture would throw on native, where the JS thread may still be reading it.
    it('disposes the recorder and the paint once it is finished, never the picture', () => {
      renderWell()

      const recorder = mock(Skia.PictureRecorder).mock.results[0].value
      const paint = mock(Skia.Paint).mock.results[0].value
      expect(recorder.dispose).toHaveBeenCalledTimes(1)
      expect(paint.dispose).toHaveBeenCalledTimes(1)
      const finished = recorder.finishRecordingAsPicture.mock.invocationCallOrder[0]
      expect(recorder.dispose.mock.invocationCallOrder[0]).toBeGreaterThan(finished)
      expect(paint.dispose.mock.invocationCallOrder[0]).toBeGreaterThan(finished)
      expect(particlesPicture().dispose).not.toHaveBeenCalled()
    })
  })

  describe('holeOutlineColor', () => {
    it('draws no outline Circle when omitted', () => {
      renderWell()

      expect(circleCalls().length).toBe(1)
    })

    it('adds exactly one more Circle call, stroked, using the default holeOutlineWidth, when given', () => {
      const holeOutlineColor = shared('#0f0')
      renderWell({ holeOutlineColor })

      expect(circleCalls().length).toBe(2)

      const outlineProps = circleCalls()[1][0]
      expect(outlineProps.style).toBe('stroke')
      expect(outlineProps.strokeWidth).toBe(1.5)
      expect(outlineProps.color).toBe(holeOutlineColor)
    })

    it('draws the fill first, then the particles, then the outline on top', () => {
      renderWell({ holeOutlineColor: shared('#0f0') })

      const [fill, outline] = mock(Circle).mock.invocationCallOrder
      const [particles] = mock(Picture).mock.invocationCallOrder
      expect(particles).toBeGreaterThan(fill)
      expect(outline).toBeGreaterThan(particles)
    })

    it('uses an explicit holeOutlineWidth instead of the default when provided', () => {
      const holeOutlineColor = shared('#0f0')
      renderWell({ holeOutlineColor, holeOutlineWidth: 4 })

      expect(circleCalls()[1][0].strokeWidth).toBe(4)
    })
  })

  describe('hole-fill Circle', () => {
    it('defaults color to foreground and opacity to 1 when holeFillColor/holeFillOpacity are omitted', () => {
      renderWell()

      const holeFillProps = circleCalls()[0][0]
      expect(holeFillProps.color).toBe(defaults.foreground)
      expect(holeFillProps.opacity).toBe(1)
    })

    it('uses holeFillColor/holeFillOpacity when provided, for the hole alone', () => {
      const holeFillColor = shared('#00f')
      renderWell({ holeFillColor, holeFillOpacity: 0.16 })

      const holeFillProps = circleCalls()[0][0]
      expect(holeFillProps.color).toBe(holeFillColor)
      expect(holeFillProps.opacity).toBe(0.16)
      expect(Math.max(...particlesPicture().circles.map((particle) => particle.alpha))).toBe(1)
      expect(particlesPicture().circles[0].color).toBe('#f04')
    })
  })

  describe('attracting', () => {
    it('true vs false compute different orbit radii at the same phase', () => {
      const progress = shared(0.2)
      const holeRadius = shared(50)

      // Particle index 0's angleRad is 0, so its cx sits exactly x.value + orbitRadius, with no cosine
      // attenuation to account for.
      const attractingCx = renderParticles({ progress, holeRadius, attracting: shared(true) })[0].cx
      const repellingCx = renderParticles({ progress, holeRadius, attracting: shared(false) })[0].cx

      expect(attractingCx).not.toBeCloseTo(repellingCx, 5)

      const phase = gravityParticlePhase(0.2, 0, DEFAULT_PARTICLE_COUNT)
      expect(attractingCx).toBeCloseTo(defaults.x.value + gravityParticleRadius(phase, 0, 50, true), 10)
      expect(repellingCx).toBeCloseTo(defaults.x.value + gravityParticleRadius(phase, 0, 50, false), 10)
    })
  })

  describe('maxHoleRadiusForScale', () => {
    it('multiplies a particle dot radius when given; leaves it at the unscaled depth radius when omitted', () => {
      const holeRadius = shared(40)
      const progress = shared(0.5)

      const unscaledR = renderParticles({ holeRadius, progress })[0].r
      const scaledR = renderParticles({ holeRadius, progress, maxHoleRadiusForScale: 80 })[0].r

      const phase = gravityParticlePhase(0.5, 0, DEFAULT_PARTICLE_COUNT)
      const orbitRadius = gravityParticleRadius(phase, 0, 40, true)
      const depthRadius = gravityParticleDotRadius(orbitRadius, 40, 0.75, 3)

      expect(unscaledR).toBeCloseTo(depthRadius, 10)
      expect(scaledR).toBeCloseTo(depthRadius * gravityParticleSizeScale(40, 80), 10)
      expect(scaledR).not.toBeCloseTo(unscaledR, 5)
    })
  })
})
