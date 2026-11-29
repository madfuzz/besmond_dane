# Besmond Dane

Walk a randomly generated Miami beachfront at sunset and throw basketballs at people. Everything is drawn in a chunky pixel-art style. Points for body part and distance; headshots trigger slow motion, a kill cam and a very dramatic ragdoll.

## Play it

- **On the web:** every push to `main` deploys `www/` to GitHub Pages (`.github/workflows/pages.yml`). Turn it on once under *Settings › Pages › Source: GitHub Actions*. The game is then at `https://<user>.github.io/<repo>/`.
- **Phone browser (local):** run `npm run serve`, open the address on your phone (same Wi‑Fi), then use *Add to Home Screen* for a full-screen app.
- **Android / iPhone app:** this folder is a Capacitor project with `android/` and `ios/` already set up (see below).

## Scoring

| Hit | Base points |
| --- | --- |
| Head | 100 |
| Chest | 50 |
| Hips | 40 |
| Legs | 30 |
| Arms | 25 |

Then multiplied by:

- **Distance:** × (1 + metres ÷ 15). A 45 m hit pays ×4.
- **Bank shot** (bounced off something first): ×1.5
- **Running target** (fleeing NPC): ×1.25
- **Combo:** +25% for each extra hit landed within 4 seconds of the last.
- Extras: **SWISH** (+250) through any hoop on a basketball court, **OVERKILL** (+15) for hitting someone already on the floor.

Headshots from more than 38 m are *orbital* headshots and launch the victim much higher.

## Controls

| | Touch | Keyboard / mouse |
| --- | --- | --- |
| Move | Drag anywhere on the left side | WASD / arrows |
| Sprint | Push the stick to the edge | Shift |
| Aim & throw | Put a thumb down on the right side to aim (the arc appears), drag to steer, lift to throw | Mouse to look; hold click or Space to aim, release to throw |
| Pause | ⏸ button | Esc / P |

## Modes

- **Free roam:** no clock.
- **2-min blitz:** highest score in two minutes. Best score is saved on the device.

Every city comes from a seed. *New city* rolls a new layout of Miami Beach at golden hour: pastel art-deco hotels with neon trim and vertical signs, glass condo towers, palm parks, street courts, plazas and parking lots, with Ocean Drive and a beach (lifeguard towers, umbrellas, surfboards) along the shore. The sun sets over the water. Balls and bodies that land in the ocean splash. Each pedestrian gets a random build, skin tone, outfit, hair, hat, name, age and job.

## Pixel-art look

The goal is detailed, realistic pixel art (think late-90s arcade sprites) rather than chunky blocks:

- **Rendering:** the 3D scene draws into a small buffer (560 px on the short side, 360 px in Battery saver), then scales up with hard pixels. A post pass applies filmic tone mapping, a little extra saturation and contrast, dark sprite-style outlines on nearby figures, and clean colour clusters with a light ordered dither. A cool fill light opposite the sun keeps figures readable against the sunset, like sprite rim lighting. Change `PIX_SHORT` in `src/game.js` for chunkier or finer pixels.
- **People:** realistic proportions built from smooth, shaped limbs (thighs, calves, biceps, forearms), hands with fingers, shoes, faces with eyes, brows, nose, ears and lips, hairstyles, hats, sleeves, shorts and socks. Each person is one continuous skinned mesh (one draw call) over an 11-bone skeleton, with weights blended across every joint so knees, elbows, shoulders, hips and waist bend smoothly, including in ragdolls. Animation is procedural and eased: hip twist and sway, shoulders counter-rotating, a bobbing stride, arms that bend more on the forward swing, idle weight shifts, breathing and glancing around.
- **World:** physically based lighting with soft sunset shadows, textured asphalt, sidewalks, grass and sand, crosswalks, art-deco facades with framed windows reflecting the sunset, curved palms with feathered fronds, extruded cars with glass and hubcaps, an ocean shader with Fresnel reflections and a sun-glitter path, and a sky with drifting lit clouds.

## Project layout

```
src/game.js        all game code (Three.js rendering, cannon-es physics)
src/shell.html     HUD, menus and styles
build.mjs          builds www/ (app bundle, libraries bundled for offline use) and dist/web.html (single-file web build)
www/               web assets Capacitor copies into the apps
android/  ios/     native projects (landscape-only, full screen)
resources/         source icon and splash used by `npm run icons`
```

Edit files in `src/`, never in `www/`, because `npm run build` overwrites `www/`.

## Building the apps

Install once: Node 20+, then `npm install`.

### Android

Needs Android Studio (it installs the Android SDK).

```bash
npm run android
```

This builds, syncs and opens Android Studio. Press **Run** with a phone plugged in (USB debugging on), or use **Build › Build App Bundle(s) / APK(s)**. For the Play Store, use **Build › Generate Signed App Bundle**.

### iPhone

Needs a Mac with Xcode 16+.

```bash
npm run ios
```

In Xcode, pick your team under *Signing & Capabilities*, choose your iPhone and press **Run**. Use **Product › Archive** to upload to TestFlight / the App Store.

### After changing the game

```bash
npm run sync
```

### Icons

Replace `resources/icon.png` (1024×1024) and `resources/splash.png` (2732×2732), then run `npm run icons`.

## Tech

- Three.js 0.160 for rendering, cannon-es 0.20 for ball and ragdoll physics.
- Each ragdoll is 11 rigid bodies joined by 10 point-to-point joints. On impact the body gets the velocity of a single spinning rigid body (so headshots produce clean backflips), plus extra speed on the struck part and random limb flailing for the first second or two.
- Ball hits are tested along the ball's whole path each frame against every body part's oriented box, so fast throws can't pass through a head.
- Throws are solved so the ball lands on whatever is under the crosshair (max range 80 m). Moving targets still have to be led.
- *Graphics: Battery saver* in the pause menu turns off shadows and lowers resolution for older phones.
