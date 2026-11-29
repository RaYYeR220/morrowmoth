# MORROWMOTH

**It swallowed the sun. It goes to the light.**

A five-minute boss fight in Decentraland. A colossal moth has eaten the morning; the island has been dark ever since. Every light you make is bait: light a lantern and it dives to it, entranced, eyespots blazing. That's your moment. Throw flares, push the night clock toward six, and bring the sun back.

**Play:** https://decentraland.org/jump?realm=morrowmoth.dcl.eth

## How it plays

| | |
|---|---|
| Move | WASD · Space (double jump) · Shift (run) |
| Light a lantern / the lighthouse | hold **E** next to it |
| Throw a flare | **Click** (once the mouse is captured) or **F** |

The boss's health bar is the sky. The fight runs on a night clock from **00:00** to **06:00**; every flare that lands on an exposed eyespot moves it ten minutes. As the clock turns, the World's own sky, sun and fog move from deep night toward dawn. At 06:00 the sun breaks out of the moth and rises over the island.

**I · Lanterns** (00:00–02:00). Light one of the four lanterns. The moth dives to the flame and hovers there, entranced. Its eyespots and belly are exposed for a few seconds before it smothers the light. Between dives it rains scale-dust (violet rings: move) and beats its wings (a violet wedge on the ground: get out of it).

**II · Dust storm** (02:00–04:00). Gusts now blow lanterns out. It sends swarms of small moths after the only other light on the island: the lantern in your hand. A thrown flare that lands on the ground keeps burning as a decoy, and the swarm flies into it and burns.

**III · Eclipse** (04:00–06:00). The lanterns are dead and the fog is thick. The moth hunts you: a ring follows you, locks, and it dives. Dodge, and it crashes into the rock with its eyes exposed. Its shockwave rolls out across the ground, so jump it. Reach the lighthouse and hold **E** to light it. The beam pins the moth in the air, and this is the last window you get.

Lose all five embers and it's **GAME OVER**. The night goes on, and you're back at the start of the phase you fell in.

## Built on Decentraland SDK 7

- **Sky / Sun / EnvironmentFog / SkyboxTime** drive the health bar: the night clock is the World's time of day.
- **ParticleSystem** for scale dust, sparks, embers, gust streams and the sunburst (within the 1,000-particle scene budget).
- **Physics** (`applyKnockbackToPlayer`, `applyImpulseToPlayer`): gusts and crashes actually throw the player.
- **VirtualCamera + InputModifier** for the intro fly-in and the sunrise.
- **LightSource**: lantern flames, the lighthouse beam, the sun in the moth's belly, the lantern in your hand. All of them are budgeted so the scene still reads on Low settings from emissives alone.
- **AvatarAttach** puts the hand lantern on your avatar, and **AvatarLocomotionSettings** tunes running and the double jump.
- **Multiplayer Server**: a "fastest dawns" leaderboard. The client only reports *started* and *saw dawn*. The server keeps the clock, checks that you're on the island, rate-limits, and owns the board in Storage.
- The moth is a part rig: painted alpha wings on hinges, a translucent belly with the sun inside, and eyespot glows that work as weak points. A small engine-free brain (`src/core/brain.ts`) runs it as a state machine.

## Run it locally

```bash
npm install
npm run start        # opens the Decentraland desktop client on the local scene
npm test             # unit tests for the clock, run state and the moth's brain
```

Requires Node 22+ and the [Decentraland desktop client](https://decentraland.org/download).

## Project layout

```
src/core     engine-free game logic: tuning, night clock, run state, moth brain (unit tested)
src/boss     moth rig and attacks
src/player   input, aiming, flares, hand lantern
src/world    island, lanterns, lighthouse, sea, sky driver
src/fx       particles, cinematics, materials, the freed sun
src/ui       HUD
src/game     the game loop and the leaderboard stone
src/server   leaderboard (Multiplayer Server)
src/shared   synced components and messages
```

## Honest limits

- The fight is single-player. Other visitors can see you, but each player fights their own moth.
- Skybox, Sun and Fog overrides don't render on the mobile app yet, so mobile players get the default sky. The fight is fully playable there, but the dawn is less dramatic.
- A cold Multiplayer Server takes about 15 s to wake. Until it does, the board shows "waking up", and a run started before then isn't recorded.

## Credits

See [CREDITS.md](CREDITS.md).

## License

Code: MIT (see [LICENSE](LICENSE)). Fonts: SIL OFL 1.1. Art and audio: see CREDITS.md.
