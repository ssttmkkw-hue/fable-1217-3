# Enchanted Realms

An original storybook 3D fantasy adventure — a playable vertical slice built for the browser with Three.js.
You guide **Wren**, a lantern-staff wayfarer, through three connected realms and wake the Heartstone that
sleeps beneath the mountain.

Everything on screen and everything you hear is generated at runtime: geometry, textures, foliage,
water, particles, the character, the score and every sound effect. There are no external art or audio assets.

## Play

```bash
npm install
npm run dev
```

Then open the printed local address. For a production bundle:

```bash
npm run build
npm run preview
```

The `dist/` folder is fully static and uses relative paths, so it can be hosted from any folder.

### Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Walk / run | `A` `D` (or arrows) | Left stick | Drag on the left half |
| Step into / out of the picture | `W` `S` | Left stick | Drag |
| Tread slowly | `Shift` | Tilt gently | Drag gently |
| Jump (hold for a full leap) | `Space` | `A` | ⤒ |
| Use / interact | `E` | `X` | ◆ |
| Cast light | `F` or click | `B` / `Y` | ✦ |
| Pause & settings | `Esc` | `Start` | Pause button |

## The journey

1. **The Emerald Forest** — a sleeping wayshrine, a balance log to an old stump, a plank bridge over the
   gorge with a hollow behind the waterfall, mossy ruins with a vine-clad tower and a rune-stone door,
   and a canopy walk between giant trees with a crystal-woken drifting platform.
2. **The Forgotten Castle** — the drawbridge and gatehouse, an overgrown courtyard, a great hall of stained
   glass and dusty light with a sun-crystal lift and brass orrery, and a spiral stair down a ruined tower.
3. **The Crystal Caverns** — a glowing river under a hanging walkway, a chasm crossed on floating stones
   raised by three singing crystals, and the sanctuary of the Heartstone.

Nine wandering wisps are hidden along the way.

## How it is built

| Area | Notes |
| --- | --- |
| Rendering | Three.js `WebGLRenderer`, PBR materials extended by shader injection (wind, foliage bending around the hero, triplanar mapping, moss, rim light, translucency, emissive pulses, height fog with sun scattering, dithered dissolve of anything that would hide the hero). Soft sun shadows, N8AO ambient occlusion, bloom, depth of field, colour grading, vignette and SMAA. |
| Textures | Painted on the GPU at start-up (albedo, normal, roughness / AO) — bark, stone, brick, flagstone, wood, fabric, metal, leaves, cavern rock. |
| World | Procedural geometry kits for flora and architecture, batched per material and spatial cell, with instanced scatter for grass, flowers, mushrooms and crystals. Each realm has its own light mood; moods blend as you travel. |
| Character | A fully procedural animator: breathing idle, gait driven by distance travelled with leg IK, jump / fall / land, climbing, balancing, pushing, interacting and casting, plus verlet cloth and hair. |
| Camera | A side-on cinematic rail with real depth, composed per-area framing, zone overrides, look-ahead, jump-stable tracking and scripted shots for the title, drawbridge and ending. |
| Physics | A floating capsule controller against BVH collision meshes (three-mesh-bvh) with moving platforms, pushable blocks, climb and balance zones, checkpoints and respawn. |
| Audio | WebAudio synthesis: a generative score per realm (strings, harp, flute, horn, glass bells), layered ambience, surface-aware footsteps, mechanisms, magic, and hall / cavern reverbs. |

Picture quality can be changed from the pause menu; it also steps down automatically if the frame rate
cannot hold. `?q=low|medium|high` forces a level.

## Project layout

```
src/
  core/      renderer + post chain, input, maths and geometry helpers
  gfx/       procedural textures, materials, sky, water, light shafts, particles
  gen/       geometry kits: organic shapes, flora, architecture
  world/     the three realms, lighting moods, stage batching
  player/    the hero's model, animator and controller
  systems/   physics, camera, interactions, audio
  ui/        title, HUD, pause, touch controls, ending
```
