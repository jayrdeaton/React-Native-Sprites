import { Circle, Group, Picture, Skia } from '@shopify/react-native-skia'
import { SharedValue, useDerivedValue } from 'react-native-reanimated'

import { gravityParticleAngleRad, gravityParticleDotRadius, gravityParticleOpacity, gravityParticlePhase, gravityParticleRadius, gravityParticleSizeScale } from './gravityParticleMath'

// Reconciled from BoxHockey's components/GravityWellMarker.tsx and Swirlio's components/
// GravityWell.tsx - the same filled-hole-plus-orbiting-particles visual, independently built twice.
// Every prop here is a SharedValue: BoxHockey's wells are static per board layout (position/size/
// polarity/color only ever changed on a real layout event, which already re-renders its own caller),
// but that staticness is the *call site*'s concern, not this component's - a plain value wrapped in
// `useSharedValue()` once behaves identically to one that's genuinely live, so this component only
// ever reads `.value`, never a plain prop, for anything that varies per well.

const DEFAULT_PARTICLE_COUNT = 14
const DEFAULT_MIN_DOT_RADIUS_PX = 0.75
const DEFAULT_MAX_DOT_RADIUS_PX = 3
const DEFAULT_HOLE_FILL_OPACITY = 1
const DEFAULT_HOLE_OUTLINE_WIDTH_PX = 1.5

// Room past the outermost dot's own edge for its anti-aliased rim.
const PICTURE_MARGIN_PX = 1

type GravityParticlesOptions = {
  x: SharedValue<number>
  y: SharedValue<number>
  holeRadius: SharedValue<number>
  attracting: SharedValue<boolean>
  progress: SharedValue<number>
  foreground: SharedValue<string>
  particleCount: number
  minDotRadius: number
  maxDotRadius: number
  maxHoleRadiusForScale?: number
}

// Every particle of one well, recorded each frame into one picture, so the canvas holds ONE moving
// value for all of them. They used to be a Circle each with its own animated cx, cy, r and opacity:
// 56 moving values a well at the default count. A Skia canvas reads every animated value it holds
// whenever anything on it re-renders, and on native reading one that has changed since is a trip from
// the JS thread to the UI thread and back, about a frame apiece. PuckTastic's board of 5 wells froze
// its JS thread for 3.5 to 6 seconds a board change that way, on a slow Android phone.
//
// The recorder is used directly, not through Skia's createPicture, which never disposes its own: on
// the web that and the paint are CanvasKit (WASM) objects no garbage collector frees, and recording
// every frame would leak about 3 KB a well a frame. Both are safe to dispose once recording is done.
// The picture itself is NOT disposed here: on native the JS thread can still be reading the last one
// as the UI thread makes the next, and a disposed picture throws there. The garbage collector frees
// pictures on both platforms (CanvasKit registers them for finalization, unlike recorders and paints).
function useGravityParticles({ x, y, holeRadius, attracting, progress, foreground, particleCount, minDotRadius, maxDotRadius, maxHoleRadiusForScale }: GravityParticlesOptions) {
  return useDerivedValue(() => {
    // Each value read once, up here: the first run is on the JS thread (Reanimated's initial value),
    // where on native reading a moving one is a trip to the UI thread. Read live rather than closed
    // over, so a dragged well or a flipped polarity shows on the very next frame.
    const centerX = x.value
    const centerY = y.value
    const radius = holeRadius.value
    const pulling = attracting.value
    const clock = progress.value
    // Optional overall scale (how big every dot gets given how strong the well currently is) on top of
    // gravityParticleDotRadius's own center-to-edge depth - maxHoleRadiusForScale omitted leaves dots
    // at their depth size (BoxHockey's wells don't scale by strength), given applies it (Swirlio's).
    const dotScale = maxHoleRadiusForScale === undefined ? 1 : gravityParticleSizeScale(radius, maxHoleRadiusForScale)

    // Recorded without bounds, a picture's are (0, 0) and up, and one drawn left of or above the origin
    // of its own Group could be culled.
    const reach = Math.abs(radius) + Math.max(minDotRadius, maxDotRadius) + PICTURE_MARGIN_PX
    const recorder = Skia.PictureRecorder()
    const canvas = recorder.beginRecording(Skia.XYWHRect(centerX - reach, centerY - reach, reach * 2, reach * 2))
    const paint = Skia.Paint()
    paint.setAntiAlias(true)
    paint.setColor(Skia.Color(foreground.value))
    const foregroundAlpha = paint.getAlphaf()

    for (let index = 0; index < particleCount; index++) {
      const phase = gravityParticlePhase(clock, index, particleCount)
      // Bounded by the hole's own edge, not some larger field beyond it - particles stay contained
      // inside the well itself (0 at the center, the hole's radius at its edge), never spilling into
      // whatever's around it.
      const orbitRadius = gravityParticleRadius(phase, 0, radius, pulling)
      const angleRad = gravityParticleAngleRad(index)
      const dotRadius = gravityParticleDotRadius(orbitRadius, radius, minDotRadius, maxDotRadius) * dotScale
      paint.setAlphaf(foregroundAlpha * gravityParticleOpacity(phase))
      canvas.drawCircle(centerX + Math.cos(angleRad) * orbitRadius, centerY + Math.sin(angleRad) * orbitRadius, dotRadius, paint)
    }

    const picture = recorder.finishRecordingAsPicture()
    paint.dispose()
    recorder.dispose()
    return picture
  })
}

export type GravityWellProps = {
  x: SharedValue<number>
  y: SharedValue<number>
  holeRadius: SharedValue<number>
  attracting: SharedValue<boolean>
  progress: SharedValue<number>
  foreground: SharedValue<string>
  holeFillColor?: SharedValue<string>
  holeFillOpacity?: number
  holeOutlineColor?: SharedValue<string>
  holeOutlineWidth?: number
  particleCount?: number
  minDotRadius?: number
  maxDotRadius?: number
  maxHoleRadiusForScale?: number
}

// Gravity's own marker. A filled hole sized by holeRadius, plus foreground-colored particles either
// falling toward its center or emanating out toward its edge depending on `attracting`, contained
// entirely within the hole itself (see gravityParticleRadius's own 0..holeRadius bound).
//
// holeFillColor/holeFillOpacity default to `foreground`/1 - BoxHockey's call site instead passes
// holeFillColor={foreground} holeFillOpacity={0.16} (a low-opacity accent-colored field, since its
// wells need to read as a zone against the board rather than a hard hole), Swirlio's passes
// holeFillColor={background} at the default full opacity (a genuine punched-through hole in the
// pattern behind it). holeOutlineColor is omitted entirely by default - no outline circle is drawn at
// all (BoxHockey's look, removed there per playtesting feedback); given, a second stroked Circle is
// drawn at the same cx/cy/r as the fill, after every particle (matching Swirlio's own "drawn last, on
// top of the particles" comment) so the hole still reads as a distinct shape against a background
// close in value to its own fill.
//
// The particles are one Picture (see useGravityParticles), which carries its own paint: an ancestor
// Group's opacity, blend mode or color filter reaches the hole and the outline but not them. Put it on
// the Group's `layer` to fade a whole well.
export function GravityWell({ x, y, holeRadius, attracting, progress, foreground, holeFillColor, holeFillOpacity, holeOutlineColor, holeOutlineWidth, particleCount, minDotRadius, maxDotRadius, maxHoleRadiusForScale }: GravityWellProps) {
  const particles = useGravityParticles({
    x,
    y,
    holeRadius,
    attracting,
    progress,
    foreground,
    particleCount: particleCount ?? DEFAULT_PARTICLE_COUNT,
    minDotRadius: minDotRadius ?? DEFAULT_MIN_DOT_RADIUS_PX,
    maxDotRadius: maxDotRadius ?? DEFAULT_MAX_DOT_RADIUS_PX,
    maxHoleRadiusForScale
  })

  return (
    <Group>
      <Circle cx={x} cy={y} r={holeRadius} color={holeFillColor ?? foreground} opacity={holeFillOpacity ?? DEFAULT_HOLE_FILL_OPACITY} />
      <Picture picture={particles} />
      {holeOutlineColor && <Circle cx={x} cy={y} r={holeRadius} style='stroke' strokeWidth={holeOutlineWidth ?? DEFAULT_HOLE_OUTLINE_WIDTH_PX} color={holeOutlineColor} />}
    </Group>
  )
}
