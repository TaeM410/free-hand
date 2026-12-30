# Free Hand 1.0.0

A spellsword stance for every race in Daggerfall Forever. Built against DFF 0.9.2 (Mod API v2.3).

## Install

1. Unzip so you have `Mods/free-hand/manifest.json`.
   Linux: `~/.config/Daggerfall Forever/Mods/free-hand/`
2. Main Menu > Mods > Rescan. Check that Free Hand is enabled.
3. Settings are under the gear on its card, and can be changed mid-game.

## How it plays

**Stance:** hold a one-handed weapon in either hand and nothing in the other.
- +8% cast speed
- Destruction spells cost 10% less

**Flow:** weave spells and strikes.
- Cast a spell that costs magicka: weapon hits deal +10% damage for 3 seconds (always at least +1).
- Land a weapon hit: spells landing in the next 3 seconds deal +10% damage. A projectile released in that time keeps the bonus while it flies.

**Bladecasting:** a new skill that starts at 5. Each Flow hit or Flow spell that lands on an enemy counts as one use. It raises when you rest, like other skills. At 100 every bonus is doubled.

## Good to know

- Shields, torches, two-handed weapons, bows, Hand Wraps and bare fists do not count.
- Lit lanterns are fine by default, because DFF hangs them at your waist. If you turned that off, turn on "A lit lantern breaks the stance".
- Dark Elves skip the stance bonus, since DFF's Spellsword Resonance already gives them one. They keep Flow and the skill. If you play with Racial Overhaul off, set "Dark Elf stance bonus" to Apply.
- Damage-over-time spells also tick harder while the Flow window is open.
- The Destruction discount covers DFF's own Destruction effects. Destruction effects added by other mods are not discounted.
- Flow does nothing against other players.

## Console

`freehand` prints your stance, live bonuses and Flow timers.

## Development

The tests run the mod through the game's own source, so you need a [Daggerfall Forever](https://github.com/Chuz13/daggerfall-forever) checkout with `npm ci` done.

```bash
DFF_REPO=/path/to/daggerfall-forever node --test tests/free-hand.test.mjs
tools/package.sh   # builds the installable zip in dist/
```

## License

MIT. See [LICENSE](LICENSE).
