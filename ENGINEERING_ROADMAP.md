# AMWAPOSOL engineering roadmap

## Product and architecture

AMWAPOSOL is a continuous, navigable 3D music installation, not a conventional
landing page. Its route moves from the ПОСОЛОСОП cave into the AMWAPOSOL city
and concert square. Published releases are the exhibits; the same release
catalog powers the music pages and the owner-managed content. The browser
application is dependency-light HTML/CSS and JavaScript, with a locally bundled
Three.js ES module. A Node HTTP handler serves the local application and API;
Vercel serves static files and the serverless API. The owner CMS uses signed
HttpOnly sessions and can store state in Redis and uploaded media in Vercel
Blob.

The rendering scene, crowd instancing, artwork, route and music system are
already substantial. This work preserves those systems and focuses first on
render lifecycle correctness and measured quality selection. No framework
migration or new runtime dependency is introduced.

## Audit findings

- Device capability detection identified software rendering and weak hardware,
  then explicitly overwrote the result with `high`. Initial automatic quality
  also selected `ultra`.
- The frame-time adaptation function returned before its existing adaptation
  logic, so advertised automatic degradation was inactive.
- Frame time was clamped to 50 ms before FPS measurement, making slower frames
  look faster than they were.
- The visibility handler restarted rendering when a tab became visible, but
  never cancelled the animation loop when it became hidden.
- The no-WebGL notice had no artwork or playable catalog. A local-media fallback
  can keep the core experience usable when 3D initialization fails.
- Existing project docs mark visual acceptance pending. The external reference
  deployment could not be reached from this environment (DNS resolution failed),
  and the browser screenshot operation timed out; neither is treated as a pass.

## Baseline recorded before implementation

| Check | Observation |
| --- | --- |
| Branch | `work/amwaposol-next-gen`, created from `main` at `f0dedf3` |
| `npm test` | Passed before changes; 20 JavaScript files syntax-checked |
| Local page | HTTP 200, 5,921 bytes, ~6.5 ms TTFB in this run |
| Local `/api/site` | HTTP 200; 43 published releases and one video |
| Browser | Chromium reported SwiftShader, 1 logical core, 2 GB device memory; 270 crowd instances |
| Render snapshot | 712 draw calls, 4,003,522 triangles, 5 exhibit textures loaded; diagnostic FPS estimate is not a sustained benchmark |
| Browser errors | 0 JavaScript console errors at initial load; 5 warnings |
| Production performance | Not measured; this software-rendered headless browser is not representative hardware |
| Reference URL | Unavailable in this environment (`ERR_NAME_NOT_RESOLVED`) |

The initial in-page FPS estimate was not a trustworthy baseline: the old code
capped measured frame deltas and suppressed adaptive changes. Do not interpret
that number as a sustained FPS result.

The first updated-browser smoke run correctly selected `Low` for the reported
SwiftShader / 1-core / 2-GB environment, created the full 3D scene and left the
loader dismissed, with zero console errors and two startup warnings. Dispatching
synthetic WebGL lifecycle events showed all 43 same-origin published covers and
native audio controls in the fallback, then hid the fallback when the restore
handler ran. This does not substitute for testing an actual GPU context loss and
recovery. No representative hardware FPS or visual comparison is claimed.

## Implemented in this branch

- Four named profiles (Ultra, High, Medium, Low), legacy Mobile preference
  migration, hardware-based initial Auto selection and sustained frame-time
  adaptation with separate downgrade/upgrade hysteresis.
- Unclamped frame-time sampling for quality decisions while keeping simulation
  delta bounded for stability.
- Animation-frame cancellation while the document is hidden and clean timing
  reset on resume.
- A local-artwork and native-audio fallback for published same-origin media
  when WebGL 2 initialization or context restoration fails.
- Built-in Node tests for device classification, profile selection and adaptive
  profile boundaries.

## Next engineering stages

1. Exercise the four profiles on real desktop, iOS Safari and Android Chrome;
   tune thresholds from measured frame-time percentiles and GPU timings.
2. Capture the listed scene checkpoints in `VISUAL_QA_REPORT.md` on real hardware,
   compare against the deployed build, and obtain owner acceptance.
3. Profile GPU/CPU hot paths and long-session memory growth before changing
   geometry, draw calls, crowd animation or post-processing.
4. Test WebGL context loss/restoration, media failure, reduced-motion behavior,
   audio synchronization, and the full owner CMS workflow in browsers.
5. Evaluate asset compression and lighting/fabric enhancements individually;
   only adopt techniques whose visual and performance impact can be measured
   without changing original artwork or composition.

## Dependencies, licensing and deployment

- No package dependency was added. The project has one declared runtime package:
  `@vercel/blob` 0.23.4 (Apache-2.0 in the lockfile). Three.js r160 is bundled
  under `js/vendor/` and carries its MIT SPDX header.
- Do not add physics, post-processing, compression or animation packages until
  a measured need and compatible license/version have been reviewed.
- `npm test` runs JavaScript syntax checks and graphics-configuration unit tests.
- Production deployment, merge to `main`, visual acceptance and hardware
  performance sign-off are intentionally not performed by this branch.

## Rollback

The work is isolated on `work/amwaposol-next-gen`. To discard it, switch back to
`main`; no production deployment or `main` update has been made.
