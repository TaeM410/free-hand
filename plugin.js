// Free Hand 1.0.1 - a spellsword stance for Daggerfall Forever (Mod API v2.3)
//
// Stance: a one-handed weapon in one hand, nothing in the other.
//   - faster casting and cheaper Destruction spells
// Flow:   weave spells and strikes.
//   - a weapon hit soon after a spell deals more damage
//   - a spell landing soon after a weapon hit has more power
// Bladecasting: a custom skill, raised by Flow, that scales every bonus up to double at 100.

export default function init(api) {
  const SKILL_ID = 'free-hand:bladecasting';

  // Engine constants a plugin cannot import (checked against DFF 0.9.2 source by the test suite).
  const SLOT_RIGHT_HAND = 19;
  const SLOT_LEFT_HAND = 21;
  const RACE_DARK_ELF = 4;
  const TORCH = 247;
  const LANTERN = 248;
  const EVERFLAME = 701; // the Everflame Torch relic, held like a torch
  const RANGE_PROJECTILES = new Set([2, 4, 5]); // target at range, area at range, chain
  // Staff, Claymore, Dai-Katana, Flail, Warhammer, War Axe, Short Bow, Long Bow, Thunderlock, Hand Wraps
  const NOT_ONE_HANDED = new Set([115, 122, 123, 125, 126, 128, 129, 130, 560, 563]);
  // Effect families DFF prices under Destruction, plus its own expanded Destruction effects.
  const DESTRUCTION_TYPES = new Set([1, 4, 5, 7, 11, 48]);
  const DESTRUCTION_KEYS = new Set(['dff:weakness_element', 'dff:elemental_weapon', 'dff:marked_for_death']);

  const t = (key, fallback, vars) => api.ui.t(key, fallback, vars);
  const num = (key, fallback) => {
    const v = Number(api.settings.get(key));
    return Number.isFinite(v) ? v : fallback;
  };
  const isMe = (entity) => !!entity?.isPlayer && !entity.peer;
  // Flow is for fighting enemies: never other players, companions or summons.
  const isFoe = (target) =>
    !!target && !target.isPlayer && target.team !== 'PlayerAlly' && target.mobileTeam !== 'PlayerAlly';

  // ── Skill ─────────────────────────────────────────────────────────────────
  const scaleAt = (skill) =>
    api.settings.get('skillScaling') === false ? 1 : 1 + Math.min(100, Math.max(0, Number(skill) || 0)) / 100;
  const scale = () => scaleAt(api.skills.getValue(SKILL_ID));
  const pct = (key, fallback, mult = scale()) => num(key, fallback) * mult;
  const show = (n) => String(Math.round(n * 10) / 10);

  api.skills.register({
    id: SKILL_ID,
    name: 'Bladecasting',
    getName: () => t('fh.skill.name', 'Bladecasting'),
    description: () =>
      t('fh.skill.desc', 'Fighting with a blade in one hand and magic in the other. Raised by weaving spells and weapon hits together.'),
    getTooltipLines: (value) => {
      const m = scaleAt(value);
      return [
        t('fh.skill.tip.stance', 'Stance: +{speed}% cast speed, -{cost}% Destruction cost.', {
          speed: show(pct('castSpeedPct', 8, m)),
          cost: show(pct('spellCostPct', 10, m)),
        }),
        t('fh.skill.tip.flow', 'Flow: +{damage}% weapon damage, +{power}% spell power.', {
          damage: show(pct('flowDamagePct', 10, m)),
          power: show(pct('flowPowerPct', 10, m)),
        }),
      ];
    },
    category: 'combat',
    primaryAttribute: 'spd',
    advancementMultiplier: 1.5,
    chargen: true,
    trainers: ['MagesGuild', 'FightersGuild'],
    guildRankSkills: [],
    enchantable: true,
    lootPool: true,
    startingValue: 5,
  });

  // ── Stance ────────────────────────────────────────────────────────────────
  const isWeapon = (item) => !!item && (item.group === 'Weapons' || item.group === 3);
  const isOneHander = (item) => isWeapon(item) && !NOT_ONE_HANDED.has(item.templateIndex);

  function lightInHand(entity) {
    const light = entity.lightSource;
    if (light?.templateIndex === TORCH || light?.templateIndex === EVERFLAME || light?.esArtifact === 'everflame-torch') return true;
    return light?.templateIndex === LANTERN && light.beltLantern !== true && api.settings.get('lanternBlocks') === true;
  }

  function inStance(entity) {
    const slots = entity?.equip?.slots;
    if (!slots || lightInHand(entity)) return false;
    const right = slots[SLOT_RIGHT_HAND] ?? null;
    const left = slots[SLOT_LEFT_HAND] ?? null;
    return (isOneHander(right) && !left) || (isOneHander(left) && !right);
  }

  const racialCoversBase = (entity) =>
    entity.raceId === RACE_DARK_ELF && api.settings.get('darkElfMode') !== 'apply';
  const hasBase = (entity) => isMe(entity) && !racialCoversBase(entity) && inStance(entity);

  function isDestruction(spell) {
    if (typeof spell?.customSchool === 'string' && api.skills.isActive(spell.customSchool)) return false;
    return (spell?.effects ?? []).some((e) => {
      if (!e || (typeof e.school === 'string' && api.skills.isActive(e.school))) return false;
      const key = typeof e.key === 'string' ? e.key.trim() : '';
      return key ? DESTRUCTION_KEYS.has(key) : DESTRUCTION_TYPES.has(e.type);
    });
  }

  api.modifiers.castSpeed('stance', (entity) => (hasBase(entity) ? pct('castSpeedPct', 8) : 0));
  api.modifiers.spellCost('stance', (entity, sp, spell) =>
    hasBase(entity) && isDestruction(spell) ? sp * (1 - Math.min(50, pct('spellCostPct', 10)) / 100) : sp,
  );

  // ── Flow windows ──────────────────────────────────────────────────────────
  // secondTick stops while the game is paused, so it drives the countdown. The wall clock only fills in the
  // fraction between two ticks (never more than one second), so a pause cannot run a window out.
  const now = () => performance.now();
  const makeWindow = () => ({ left: 0, at: 0 });
  const afterHit = makeWindow(); // a weapon hit landed: spells are stronger
  const afterSpell = makeWindow(); // a spell was cast: weapon hits are stronger
  const inFlight = makeWindow(); // a projectile released during afterHit, still flying
  const remaining = (w) => (w.left > 0 ? Math.max(0, w.left - Math.min(1, Math.max(0, now() - w.at) / 1000)) : 0);
  const isOpen = (w) => remaining(w) > 0;
  const setWindow = (w, seconds) => {
    w.left = seconds;
    w.at = now();
  };
  const FLIGHT_SECONDS = 4;
  const isProjectile = (spell) => RANGE_PROJECTILES.has(spell?.rangeType);

  api.modifiers.weaponBlow('flow', (weapon, damage, attacker, target) => {
    if (!(damage > 0) || !isMe(attacker) || !isFoe(target)) return damage;
    if (!isOneHander(weapon) || !isOpen(afterSpell) || !inStance(attacker)) return damage;
    const bonus = pct('flowDamagePct', 10);
    return bonus > 0 ? Math.max(damage + 1, Math.round(damage * (1 + bonus / 100))) : damage;
  });

  // The engine does not say which spell is landing here, so a projectile in flight is only known by its window.
  // Leaving the stance ends the bonus, for the projectile too.
  api.modifiers.spellPower('flow', (caster, target) =>
    isMe(caster) && isFoe(target) && (isOpen(afterHit) || isOpen(inFlight)) && inStance(caster) ? pct('flowPowerPct', 10) : 0,
  );

  api.events.on('combatAttackResolved', (evt) => {
    if (!isMe(evt?.attacker) || !evt.hit || !(evt.damage > 0) || !isFoe(evt.target)) return;
    if (!isOneHander(evt.weapon) || !inStance(evt.attacker)) return;
    if (isOpen(afterSpell)) api.skills.tally(SKILL_ID, 1);
    setWindow(afterHit, num('flowSeconds', 3));
    syncChip();
  });

  // Touch, area and self spells land BEFORE this event; projectiles land after it.
  api.events.on('playerCast', ({ entity, spell, cost } = {}) => {
    if (!isMe(entity) || !(cost > 0) || !inStance(entity)) return;
    // A touch, area or self spell must not cancel a projectile that is still flying.
    if (isProjectile(spell)) setWindow(inFlight, isOpen(afterHit) ? FLIGHT_SECONDS : 0);
    setWindow(afterSpell, num('flowSeconds', 3));
    syncChip();
  });

  const paidCasts = new WeakSet(); // one skill use per cast, however many foes it hits
  api.events.on('spellLanded', (info) => {
    if (!isMe(info?.caster) || info.self) return;
    const cast = info.cast;
    if (!cast || typeof cast !== 'object' || !(cast.cost > 0)) return;
    const projectile = isProjectile(info.spell);
    const empowered = (isOpen(afterHit) || (projectile && isOpen(inFlight))) && inStance(info.caster);
    // `reflected` counts the effects the foe turned back.
    if (empowered && isFoe(info.target) && !info.r?.reflected && !paidCasts.has(cast)) {
      paidCasts.add(cast);
      api.skills.tally(SKILL_ID, 1);
    }
    // The projectile arrived: let the rest of its area or chain land, then close.
    if (projectile && isOpen(inFlight)) setWindow(inFlight, Math.min(1, remaining(inFlight)));
  });

  // ── HUD ───────────────────────────────────────────────────────────────────
  let chipKey = '';
  function syncChip() {
    const me = api.player.getEntity();
    const active = api.settings.get('showChip') !== false && isMe(me) && inStance(me);
    if (!active) {
      if (chipKey) api.ui.clearStatusChip('stance');
      chipKey = '';
      return;
    }
    const toSpell = Math.ceil(remaining(afterHit));
    const toBlade = Math.ceil(remaining(afterSpell));
    const m = scale();
    const lines = [];
    if (hasBase(me)) {
      lines.push(
        t('fh.chip.stance', '+{speed}% cast speed, -{cost}% Destruction cost.', {
          speed: show(pct('castSpeedPct', 8, m)),
          cost: show(pct('spellCostPct', 10, m)),
        }),
      );
    } else {
      lines.push(t('fh.chip.darkElf', 'Spellsword Resonance already grants your stance bonus. Flow still applies.'));
    }
    lines.push(
      toSpell > 0
        ? t('fh.chip.spellReady', 'Next spell: +{power}% power ({sec}s).', { power: show(pct('flowPowerPct', 10, m)), sec: toSpell })
        : t('fh.chip.spellIdle', 'Land a weapon hit to empower your spells.'),
      toBlade > 0
        ? t('fh.chip.bladeReady', 'Weapon hits: +{damage}% damage ({sec}s).', { damage: show(pct('flowDamagePct', 10, m)), sec: toBlade })
        : t('fh.chip.bladeIdle', 'Cast a spell to empower your weapon.'),
    );
    const left = Math.max(toSpell, toBlade);
    const key = JSON.stringify([left, lines]);
    if (key === chipKey) return;
    chipKey = key;
    api.ui.setStatusChip('stance', {
      name: left > 0 ? t('fh.chip.flow', 'Free Hand: Flow') : t('fh.chip.name', 'Free Hand'),
      kind: left > 0 ? 'set' : 'buff',
      glyph: 'arcane',
      foot: left > 0 ? `${left}s` : '',
      meta: t('fh.chip.meta', 'Spellsword stance'),
      lines,
    });
  }

  api.events.on('secondTick', () => {
    for (const w of [afterHit, afterSpell, inFlight]) if (w.left > 0) setWindow(w, remaining(w));
    syncChip();
  });
  api.settings.onChange(() => syncChip());
  syncChip();

  // ── Console ───────────────────────────────────────────────────────────────
  api.console.register('freehand', 'Show Free Hand stance, Flow and Bladecasting state', 'freehand', () => {
    const me = api.player.getEntity();
    if (!me) return 'Free Hand: no character loaded.';
    const m = scale();
    return [
      `Free Hand: stance=${inStance(me) ? 'on' : 'off'}, stanceBonus=${hasBase(me) ? 'on' : 'off'}, Bladecasting=${api.skills.getValue(SKILL_ID)}`,
      `cast speed +${show(pct('castSpeedPct', 8, m))}%, Destruction cost -${show(Math.min(50, pct('spellCostPct', 10, m)))}%`,
      `Flow: weapon +${show(pct('flowDamagePct', 10, m))}% (${remaining(afterSpell).toFixed(1)}s), spells +${show(pct('flowPowerPct', 10, m))}% (${remaining(afterHit).toFixed(1)}s)`,
    ].join(' | ');
  });
}
