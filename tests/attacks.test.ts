import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  COMBAT_DURATION,
  PIECE_TYPES,
} from '../shared/rules';
import {
  analyzeHitboxes,
  buildScene,
  getAttackController,
  sceneHitsCircle,
  type Hitbox,
  type Point,
  type Scene,
} from '../src/game/attacks/PieceAttackController';
import {
  computeSafeTiles,
  escapeReachable,
  pointTile,
  safeNeighbors,
  type Tile,
} from '../src/game/attacks/dodgeability';
import { BishopAttackController } from '../src/game/attacks/bishopAttack';
import { KingAttackController } from '../src/game/attacks/kingAttack';
import { KnightAttackController } from '../src/game/attacks/knightAttack';
import { PawnAttackController } from '../src/game/attacks/pawnAttack';
import { QueenAttackController } from '../src/game/attacks/queenAttack';
import { ROOK_BOX_SIZE, ROOK_COUNT, RookAttackController } from '../src/game/attacks/rookAttack';
import {
  ROYAL_FAINT_RED,
  ROYAL_RING_PAWNS,
} from '../src/game/attacks/royalAttack';
import { ARENA_COLS, TILE } from '../src/game/attacks/occupancy';

const SEEDS = [1, 2, 3, 7, 42, 99, 1337, 2024, 555001, 987654];
const TARGET: Point = { x: 176, y: 164 };
const PLAYER_TILE = pointTile(TARGET.x, TARGET.y);

function prefixHitboxes(hitboxes: Hitbox[], eventId: string): Hitbox[] {
  return hitboxes.filter((hitbox) => hitbox.id === eventId || hitbox.id.startsWith(`${eventId}-`));
}

function centerOf(hitbox: Hitbox): { x: number; y: number } {
  return {
    x: hitbox.x + (hitbox.shape === 'circle' ? 0 : (hitbox.w ?? 0) / 2),
    y: hitbox.y + (hitbox.shape === 'circle' ? 0 : (hitbox.h ?? 0) / 2),
  };
}

function mergeScenes(a: Scene, b: Scene): Scene {
  return {
    ...a,
    visuals: [...a.visuals, ...b.visuals],
    hitboxes: [...a.hitboxes, ...b.hitboxes],
  };
}

function assertDodgeable(scene: Scene, tile: Tile, label: string): void {
  const safe = computeSafeTiles(scene);
  assert.ok(safe.length >= 1, `${label}: güvenli kare kalmadı`);
  const escape = escapeReachable(scene, tile);
  assert.ok(escape.ok, `${label}: oyuncu karesinden güvenli komşuya erişilemedi`);
}

test('a) her taşın telegraph sonunda hitbox açılır, çıkışta kapanır', () => {
  for (const type of PIECE_TYPES) {
    const duration = COMBAT_DURATION[type];
    for (const seed of SEEDS) {
      const controller = getAttackController(type, seed, duration);
      assert.ok(controller.events.length > 0, `${type} seed ${seed} olay üretmeli`);

      for (const event of controller.events) {
        assert.ok(event.activeEnd > event.activeStart, `${event.id} aktif pencere pozitif`);
        assert.ok(event.telegraphStart <= event.activeStart, `${event.id} faz sırası`);
        assert.ok(
          event.activeEnd <= duration,
          `${event.id} süre içinde kalmalı (activeEnd=${event.activeEnd}, duration=${duration})`,
        );

        // Telegraphta hitbox kapalı, görsel uyarı var.
        if (event.activeStart > event.telegraphStart) {
          const teleScene = controller.sample(event.telegraphStart + 1, TARGET);
          assert.equal(
            prefixHitboxes(teleScene.hitboxes, event.id).length,
            0,
            `${event.id} telegraph sırasında hitbox kapalı olmalı`,
          );
          assert.ok(
            teleScene.visuals.length > 0,
            `${event.id} telegraph sırasında görsel uyarı olmalı`,
          );
          const otherActive = controller.events.some(
            (other) =>
              other !== event &&
              other.activeStart <= event.telegraphStart + 1 &&
              event.telegraphStart + 1 < other.activeEnd,
          );
          if (!otherActive) {
            assert.ok(
              teleScene.phase === 'telegraph' || teleScene.phase === 'lock',
              `${event.id} telegraph fazı`,
            );
          }
        }

        // Aktif pencerenin ilk anında hitbox açılır.
        const activeScene = controller.sample(event.activeStart + 1, TARGET);
        assert.ok(
          prefixHitboxes(activeScene.hitboxes, event.id).length > 0,
          `${event.id} aktif başlangıçta hitbox açık olmalı`,
        );

        // Çıkışta hitbox kapanır.
        if (event.activeEnd < duration) {
          const exitScene = controller.sample(event.activeEnd, TARGET);
          assert.equal(
            prefixHitboxes(exitScene.hitboxes, event.id).length,
            0,
            `${event.id} çıkışta hitbox kapanmalı`,
          );
        }
      }
    }
  }
});

test('b) piyon ve fil aynı anda en az 4 saldırı üretir; piyon sınırları korunur', () => {
  // Piyon: aynı anda 4+ iniş.
  for (let seed = 1; seed <= 220; seed += 1) {
    const controller = getAttackController('pawn', seed, COMBAT_DURATION.pawn);
    assert.ok(controller instanceof PawnAttackController);
    assert.ok(controller.descents.length >= 1 && controller.descents.length <= 14);
    let maxActive = 0;
    for (let t = 0; t <= COMBAT_DURATION.pawn; t += 16) {
      const scene = controller.sample(t, TARGET);
      maxActive = Math.max(maxActive, scene.hitboxes.length);
    }
    assert.ok(maxActive >= 4, `piyon aynı anda 4+ aktif olmalı (${maxActive})`);

    let boundaryDescents = 0;
    let previousNewCol = -1;
    for (const descent of controller.descents) {
      assert.ok(Math.abs(descent.dir) === 1, 'kayma tek karo');
      assert.equal(descent.newCol, descent.col + descent.dir, 'yeni sütun komşu');
      assert.ok(descent.newCol >= 0 && descent.newCol < ARENA_COLS, 'yeni sütun arena içinde');
      if (descent.col === 0) {
        boundaryDescents += 1;
        assert.equal(descent.dir, 1, 'sol sınırda içeri (sağa) döner');
      }
      if (descent.col === ARENA_COLS - 1) {
        boundaryDescents += 1;
        assert.equal(descent.dir, -1, 'sağ sınırda içeri (sola) döner');
      }
      assert.notEqual(descent.col, previousNewCol, 'ardışık inişler aynı sütunu tekrar etmez');
      assert.notEqual(descent.col, descent.newCol, 'kayma farklı sütuna gider');
      previousNewCol = descent.newCol;
    }

    for (let t = 0; t <= COMBAT_DURATION.pawn; t += 8) {
      const scene = controller.sample(t, TARGET);
      for (const hitbox of scene.hitboxes) {
        assert.ok(Number.isFinite(hitbox.x) && Number.isFinite(hitbox.y), 'sonlu koordinat');
        const margin = TILE / 2 - 0.01;
        assert.ok(hitbox.x >= margin, `piyon sol sınırı aşmamalı (x=${hitbox.x})`);
        assert.ok(hitbox.x <= ARENA_WIDTH - margin, `piyon sağ sınırı aşmamalı (x=${hitbox.x})`);
      }
    }
    if (boundaryDescents === 0) continue;
  }

  let testedBoundary = false;
  for (let seed = 1; seed <= 220 && !testedBoundary; seed += 1) {
    const controller = getAttackController('pawn', seed, COMBAT_DURATION.pawn);
    assert.ok(controller instanceof PawnAttackController);
    if (
      controller.descents.some(
        (descent) => descent.col === 0 || descent.col === ARENA_COLS - 1,
      )
    ) {
      testedBoundary = true;
    }
  }
  assert.ok(testedBoundary, 'en az bir sınır kayması test edildi');

  // Fil: aynı anda 3+ kayış.
  for (let seed = 1; seed <= 160; seed += 1) {
    const controller = getAttackController('bishop', seed, COMBAT_DURATION.bishop);
    assert.ok(controller instanceof BishopAttackController);
    assert.ok(controller.slides.length >= 1 && controller.slides.length <= 12);
    let maxActive = 0;
    for (let t = 0; t <= COMBAT_DURATION.bishop; t += 16) {
      const scene = controller.sample(t, TARGET);
      maxActive = Math.max(maxActive, scene.hitboxes.length);
    }
    assert.ok(maxActive >= 3, `fil aynı anda 3+ aktif olmalı (${maxActive})`);
    for (const slide of controller.slides) {
      assert.ok(slide.event.activeEnd <= COMBAT_DURATION.bishop);
    }
  }
});

test('c) at aynı anda birden çok iniş üretir, sıçrama sınırı/snapshot korunur', () => {
  for (let seed = 1; seed <= 220; seed += 1) {
    const duration = COMBAT_DURATION.knight;
    const controller = getAttackController('knight', seed, duration);
    assert.ok(controller instanceof KnightAttackController);

    assert.equal(controller.initialLandings.length, 3, 'üç at aynı anda iner');
    assert.ok(controller.hops.length >= 1 && controller.hops.length <= 9, 'L turu en fazla 3x3 hedef');
    assert.ok(
      controller.chaseJumps.length >= 1 && controller.chaseJumps.length <= 3,
      'sıçrama denemesi en fazla 3',
    );

    let maxActive = 0;
    for (let t = 0; t <= duration; t += 8) {
      const scene = controller.sample(t, TARGET);
      maxActive = Math.max(maxActive, scene.hitboxes.length);
    }
    assert.ok(maxActive >= 3, `at aynı anda 3+ iniş üretmeli (${maxActive})`);

    for (let i = 1; i < controller.chaseJumps.length; i += 1) {
      const gap =
        controller.chaseJumps[i].event.telegraphStart -
        controller.chaseJumps[i - 1].event.activeEnd;
      assert.ok(gap >= 350, `sıçramalar arası recovery en az 350 ms (${gap})`);
    }

    for (const event of controller.events) {
      assert.ok(Number.isFinite(event.activeStart) && Number.isFinite(event.activeEnd));
      assert.ok(event.activeEnd <= duration, 'at saldırısı süre içinde biter');
    }

    // L geçişlerinde hitbox kapalı; yalnızca iniş karesinde tek hitbox.
    for (const hop of controller.hops) {
      const warning = controller.sample(hop.event.telegraphStart + 10, { x: 2, y: 2 });
      assert.equal(prefixHitboxes(warning.hitboxes, hop.event.id).length, 0, 'geçişte hitbox yok');
      const landing = controller.sample(hop.event.activeStart + 1, { x: 2, y: 2 });
      const boxes = prefixHitboxes(landing.hitboxes, hop.event.id);
      assert.equal(boxes.length, 1, 'iniş karesinde tek hitbox');
      const box = boxes[0];
      assert.ok(box.x >= 0 && box.y >= 0, 'hitbox arena içinde');
      assert.ok((box.x ?? 0) + (box.w ?? 0) <= ARENA_WIDTH, 'hitbox sağ sınır içinde');
      assert.ok((box.y ?? 0) + (box.h ?? 0) <= ARENA_HEIGHT, 'hitbox alt sınır içinde');
    }

    // Tüm süre boyunca sonsuz döngü olmadan örneklenebilmeli.
    for (let t = 0; t <= duration; t += 16) {
      controller.sample(t, TARGET);
    }
  }

  // Snapshot testi: telegraph başında hedef A, aktif anda hedef B -> hitbox A'da kalır.
  const controller = getAttackController('knight', 42, COMBAT_DURATION.knight);
  assert.ok(controller instanceof KnightAttackController);
  const jump = controller.chaseJumps[0];
  const tileA = { r: 2, c: 3 };
  const tileB = { r: 6, c: 8 };
  const pointA: Point = { x: tileA.c * TILE + TILE / 2, y: tileA.r * TILE + TILE / 2 };
  const pointB: Point = { x: tileB.c * TILE + TILE / 2, y: tileB.r * TILE + TILE / 2 };
  controller.sample(jump.event.telegraphStart, pointA);
  const activeScene = controller.sample(jump.event.activeStart + 1, pointB);
  const box = prefixHitboxes(activeScene.hitboxes, jump.event.id)[0];
  assert.ok(box, 'sıçrama inişinde hitbox var');
  const center = centerOf(box);
  assert.ok(
    Math.abs(center.x - pointA.x) <= 1 && Math.abs(center.y - pointA.y) <= 1,
    'sıçrama snapshot hedefe iner (canlı hedefe değil)',
  );
  assert.ok(
    Math.abs(center.x - pointB.x) > TILE || Math.abs(center.y - pointB.y) > TILE,
    'canlı hedef B kullanılmaz',
  );

  // Ardışık sıçramalarda aynı hedef kare seçilmez (oyuncu sabit dursa bile).
  const fixed = getAttackController('knight', 7, COMBAT_DURATION.knight);
  assert.ok(fixed instanceof KnightAttackController);
  for (let t = 0; t <= COMBAT_DURATION.knight; t += 8) fixed.sample(t, TARGET);
  for (let i = 1; i < fixed.chaseJumps.length; i += 1) {
    const previous = fixed.chaseJumps[i - 1].tile;
    const current = fixed.chaseJumps[i].tile;
    assert.ok(previous && current, 'sıçrama hedefleri çözüldü');
    assert.ok(
      previous.r !== current.r || previous.c !== current.c,
      'ardışık sıçramalar aynı kareyi tekrar etmez',
    );
  }
});

test('d) 6 kale aynı anda saldırır; her biri aynı çizgiden geçer ve döner', () => {
  for (let seed = 1; seed <= 160; seed += 1) {
    const controller = getAttackController('rook', seed, COMBAT_DURATION.rook);
    assert.ok(controller instanceof RookAttackController);
    assert.equal(controller.pairs.length, ROOK_COUNT, 'aynı anda 6 kale');
    const startTimes = new Set(controller.pairs.map((pair) => pair.passEvent.telegraphStart));
    assert.equal(startTimes.size, 1, 'altısı aynı anda girişe başlar');
    const activeStarts = new Set(controller.pairs.map((pair) => pair.passEvent.activeStart));
    assert.equal(activeStarts.size, 1, 'altısı aynı anda aktif olur');

    // Altısının da hitbox'ı aynı anda sahnede.
    const together = Math.max(...controller.pairs.map((pair) => pair.passEvent.activeStart)) + 10;
    const togetherScene = controller.sample(together, TARGET);
    for (const pair of controller.pairs) {
      assert.ok(
        prefixHitboxes(togetherScene.hitboxes, pair.passEvent.id).length === 1,
        '6 kale aynı anda sahnede',
      );
    }
    assert.equal(togetherScene.hitboxes.length, ROOK_COUNT, 'tam 6 kale hitbox');

    for (const pair of controller.pairs) {
      const pass = pair.passEvent;
      const ret = pair.returnEvent;
      assert.equal(pass.exclaim, true, 'gidişte "!" bayrağı açık');
      assert.equal(ret.exclaim, false, 'dönüşte "!" bayrağı kapalı');
      assert.equal(ret.activeStart - pass.activeEnd, 2000, 'dönüş tam 2000 ms sonra başlar');

      const warnScene = controller.sample(pass.telegraphStart + 1, TARGET);
      assert.equal(warnScene.exclaim, true, 'uyarıda "!" aktif');
      assert.ok(warnScene.visuals.some((cue) => cue.kind === 'exclaim' && cue.exclaim === true));
      assert.equal(prefixHitboxes(warnScene.hitboxes, pass.id).length, 0, 'uyarıda hitbox yok');

      const passBox: Hitbox | undefined = prefixHitboxes(
        controller.sample(pass.activeEnd - 20, TARGET).hitboxes,
        pass.id,
      )[0];
      const returnBox: Hitbox | undefined = prefixHitboxes(
        controller.sample(ret.activeStart + 20, TARGET).hitboxes,
        ret.id,
      )[0];
      assert.ok(passBox && returnBox, 'gidiş ve dönüş hitbox üretir');
      assert.equal(passBox.shape, 'rect');
      assert.equal(passBox.w, ROOK_BOX_SIZE, 'kutu kale görseli boyutunda');
      assert.equal(passBox.h, ROOK_BOX_SIZE, 'kutu kare');
      assert.equal(passBox.sprite, 'piece.w_rook', 'hitbox kale görseli taşır');
      assert.equal(returnBox.w, ROOK_BOX_SIZE, 'dönüş aynı boyut');
      assert.equal(returnBox.sprite, 'piece.w_rook', 'dönüşte de kale görseli');

      // Aynı çizgi: sabit koordinat (dikey harekette x, yatay harekette y) eşit olmalı.
      if (pair.verticalMotion) {
        assert.equal(centerOf(passBox).x, centerOf(returnBox).x, 'aynı dikey çizgi');
        assert.equal(centerOf(passBox).x, pair.lineCenter, 'çizgi merkezi sabit');
      } else {
        assert.equal(centerOf(passBox).y, centerOf(returnBox).y, 'aynı yatay çizgi');
        assert.equal(centerOf(passBox).y, pair.lineCenter, 'çizgi merkezi sabit');
      }

      // Gidiş ve dönüş aynı çizgi üzerinde zıt yönde hareket eder.
      const travelMs = pass.activeEnd - pass.activeStart;
      const along = (box: Hitbox): number =>
        pair.verticalMotion ? centerOf(box).y : centerOf(box).x;
      const passEarly = prefixHitboxes(
        controller.sample(pass.activeStart + travelMs * 0.25, TARGET).hitboxes,
        pass.id,
      )[0];
      const passLate = prefixHitboxes(
        controller.sample(pass.activeStart + travelMs * 0.75, TARGET).hitboxes,
        pass.id,
      )[0];
      const retEarly = prefixHitboxes(
        controller.sample(ret.activeStart + travelMs * 0.25, TARGET).hitboxes,
        ret.id,
      )[0];
      const retLate = prefixHitboxes(
        controller.sample(ret.activeStart + travelMs * 0.75, TARGET).hitboxes,
        ret.id,
      )[0];
      assert.ok(passEarly && passLate && retEarly && retLate, 'hareket örnekleri alındı');
      assert.ok(
        (along(passLate) - along(passEarly)) * (along(retLate) - along(retEarly)) < 0,
        'gidiş ve dönüş zıt yönde',
      );
    }
  }
});

test('e) vezir: ünlemli giriş, soluk kırmızı 8 yön, eşzamanlı flaş, 4 eksen + 8 çapraz + halka', () => {
  for (const seed of [...SEEDS, 11, 23, 57, 101, 305]) {
    const duration = COMBAT_DURATION.queen;
    const controller = getAttackController('queen', seed, duration);
    assert.ok(controller instanceof QueenAttackController);
    assert.equal(controller.cycles.length, 1, 'vezir tek dizi');

    const kinds = controller.events.map((event) => event.kind);
    assert.equal(kinds.filter((k) => k.endsWith('_entry')).length, 1, 'tek giriş');
    assert.equal(kinds.filter((k) => k.endsWith('_rays')).length, 1, 'tek ışın deseni');
    assert.equal(kinds.filter((k) => k.endsWith('_axis')).length, 4, '4 eksen hareketi');
    assert.equal(kinds.filter((k) => k.endsWith('_diagonal')).length, 8, '8 çapraz atak');
    assert.equal(kinds.filter((k) => k.endsWith('_final')).length, 1, 'son çapraz geçiş');
    assert.equal(kinds.filter((k) => k.endsWith('_ring')).length, 1, 'piyon halkası');

    // "!" yalnızca ilk girişte görünür.
    const entry = controller.events.find((event) => event.kind.endsWith('_entry'));
    assert.ok(entry);
    const entryTele = controller.sample(entry.telegraphStart + 1, TARGET);
    assert.equal(entryTele.exclaim, true, 'ilk girişte "!" var');
    assert.ok(entryTele.visuals.some((cue) => cue.kind === 'exclaim' && cue.exclaim === true));
    for (const event of controller.events) {
      if (event.id === entry.id) continue;
      const tele = controller.sample(event.telegraphStart + 1, TARGET);
      assert.ok(
        !tele.visuals.some((cue) => cue.exclaim === true),
        `${event.id}: "!" yalnızca ilk girişte görünür`,
      );
    }

    // Soluk kırmızı 8 yön boşluklarla işaretlenir, sonra hepsi aynı anda parlar.
    const rays = controller.events.find((event) => event.kind.endsWith('_rays'));
    assert.ok(rays);
    const raysTele = controller.sample(rays.telegraphStart + 10, TARGET);
    const rayCues = raysTele.visuals.filter(
      (cue) => cue.kind === 'lane' && cue.color.toLowerCase() === ROYAL_FAINT_RED,
    );
    assert.ok(rayCues.length >= 12 && rayCues.length < 32, 'soluk kırmızı yönler boşluklu');
    const raysActive = controller.sample(rays.activeStart + 5, TARGET);
    const flash = prefixHitboxes(raysActive.hitboxes, rays.id).filter((box) => box.lane);
    const lanes = new Set(flash.map((box) => box.lane));
    assert.ok(
      lanes.has('horizontal') && lanes.has('vertical') && lanes.has('diagonal'),
      'tüm yönler aynı anda parlak kırmızı parlar',
    );
    assert.ok(
      computeSafeTiles({ hitboxes: flash, visuals: [] }).length >= 1,
      'parlamada kaçış boşluğu kalır',
    );

    // Her hareket bir öncekinden hızlı; eksen hatları oyuncunun konumuna göre.
    const dashes = controller.events.filter(
      (event) =>
        event.kind.endsWith('_axis') ||
        event.kind.endsWith('_diagonal') ||
        event.kind.endsWith('_final'),
    );
    assert.equal(dashes.length, 13, '4 eksen + 8 çapraz + son geçiş');
    for (let i = 1; i < dashes.length; i += 1) {
      const prev = dashes[i - 1].activeEnd - dashes[i - 1].activeStart;
      const cur = dashes[i].activeEnd - dashes[i].activeStart;
      assert.ok(cur < prev, `hareket ${i} öncekinden hızlı (${cur} < ${prev})`);
    }
    const playerTile = pointTile(TARGET.x, TARGET.y);
    for (const ev of controller.events.filter((event) => event.kind.endsWith('_axis'))) {
      const box: Hitbox | undefined = prefixHitboxes(
        controller.sample(ev.activeStart + 1, TARGET).hitboxes,
        ev.id,
      )[0];
      assert.ok(box, 'eksen hareketi hitbox üretir');
      if (box.lane === 'horizontal') {
        assert.ok(
          Math.abs(box.y - (playerTile.r * TILE + TILE / 2)) <= 2,
          'yatay hareket oyuncunun satırında',
        );
      } else {
        assert.equal(box.lane, 'vertical');
        assert.ok(
          Math.abs(box.x - (playerTile.c * TILE + TILE / 2)) <= 2,
          'dikey hareket oyuncunun sütununda',
        );
      }
    }
    for (const ev of controller.events.filter((event) => event.kind.endsWith('_diagonal'))) {
      const box: Hitbox | undefined = prefixHitboxes(
        controller.sample(ev.activeStart + 1, TARGET).hitboxes,
        ev.id,
      )[0];
      assert.ok(box, 'çapraz hareket hitbox üretir');
      assert.equal(box.lane, 'diagonal');
    }

    // Piyon halkası: başta aralarında boşluk yok, ilerledikçe açılır.
    const ring = controller.events.find((event) => event.kind.endsWith('_ring'));
    assert.ok(ring);
    const ringStart = prefixHitboxes(
      controller.sample(ring.activeStart + 1, TARGET).hitboxes,
      ring.id,
    );
    const ringLate = prefixHitboxes(
      controller.sample(ring.activeEnd - 20, TARGET).hitboxes,
      ring.id,
    );
    assert.equal(ringStart.length, ROYAL_RING_PAWNS, 'halka piyon sayısı');
    assert.equal(ringLate.length, ROYAL_RING_PAWNS, 'halka piyon sayısı korunur');
    const spacing = (a: Hitbox, b: Hitbox): number => Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(
      spacing(ringStart[0], ringStart[1]) < 2 * (ringStart[0].r ?? 0),
      'başta piyonlar arasında boşluk yok',
    );
    assert.ok(
      spacing(ringLate[0], ringLate[1]) > 2 * (ringLate[0].r ?? 0),
      'ilerledikçe araları açılır',
    );
  }
});

test('f) şah vezirle aynı diziyi iki kez kullanır; kapalı kutu oluşturmaz', () => {
  for (const seed of SEEDS) {
    const duration = COMBAT_DURATION.king;
    const controller = getAttackController('king', seed, duration);
    assert.ok(controller instanceof KingAttackController);
    assert.equal(controller.cycles.length, 2, 'şah aynı diziyi iki kez kullanır');
    const kinds = controller.events.map((event) => event.kind);
    assert.equal(kinds.filter((k) => k.endsWith('_axis')).length, 8, '2x4 eksen');
    assert.equal(kinds.filter((k) => k.endsWith('_diagonal')).length, 16, '2x8 çapraz');
    assert.equal(kinds.filter((k) => k.endsWith('_ring')).length, 2, '2 halka');

    // "!" yalnızca ilk girişte.
    let exclaimCount = 0;
    for (const event of controller.events) {
      const tele = controller.sample(event.telegraphStart + 1, TARGET);
      if (tele.visuals.some((cue) => cue.exclaim === true)) exclaimCount += 1;
    }
    assert.equal(exclaimCount, 1, '"!" yalnızca ilk girişte');
  }

  // Oyuncunun karesi hiçbir tick'te 0 güvenli komşuya sahip olmaz.
  for (let seed = 1; seed <= 80; seed += 1) {
    const duration = COMBAT_DURATION.king;
    const controller = getAttackController('king', seed, duration);
    for (let t = 0; t <= duration; t += 16) {
      const scene = controller.sample(t, TARGET);
      const safeN = safeNeighbors(scene, PLAYER_TILE);
      assert.ok(safeN.length >= 1, `şah seed ${seed} t=${t}: kapalı kutu (0 güvenli komşu)`);
      assert.ok(
        escapeReachable(scene, PLAYER_TILE).ok,
        `şah seed ${seed} t=${t}: kaçış karesi erişilemiyor`,
      );
    }
  }
});

test('g) kaçılabilirlik doğrulayıcısı: at ve şah tek başına / diğer taşlarla güvenli komşu bırakır', () => {
  // Tek başına At ve Şah: her tick'te güvenli kareler ve BFS ile ulaşılabilir kaçış.
  for (const type of ['knight', 'king'] as const) {
    const duration = COMBAT_DURATION[type];
    for (const seed of SEEDS) {
      for (let t = 0; t <= duration; t += 16) {
        const scene = buildScene(type, seed, t, duration, TARGET);
        assertDodgeable(scene, PLAYER_TILE, `${type} seed ${seed} t=${t}`);
      }
    }
  }

  // Diğer taşlarla birlikte: birleşik sahne de güvenli komşu/koridor bırakır.
  for (const type of ['knight', 'king'] as const) {
    const duration = COMBAT_DURATION[type];
    for (const seed of SEEDS.slice(0, 5)) {
      for (const otherType of PIECE_TYPES) {
        const otherDuration = COMBAT_DURATION[otherType];
        for (let step = 0; step < 6; step += 1) {
          const t = (seed * 137 + step * 811) % duration;
          const base = buildScene(type, seed, t, duration, TARGET);
          const otherT = (seed * 211 + step * 577) % otherDuration;
          const otherSeed = seed * 13 + step * 7 + 1;
          const other = buildScene(otherType, otherSeed, otherT, otherDuration, TARGET);
          const merged = mergeScenes(base, other);
          assertDodgeable(
            merged,
            PLAYER_TILE,
            `${type}+${otherType} seed ${seed} step ${step}`,
          );
          assert.ok(
            analyzeHitboxes(merged.hitboxes).coverage <= 0.75 + 1e-9,
            `${type}+${otherType}: kaplama %75 sınırı`,
          );
        }
      }
    }
  }
});

test('g2) çoklu saldırı simülasyonunda her tick güvenli kaçış karesi kalır', () => {
  for (const type of PIECE_TYPES) {
    const duration = COMBAT_DURATION[type];
    for (const seed of SEEDS) {
      for (let t = 0; t <= duration; t += 16) {
        const scene = buildScene(type, seed, t, duration, TARGET);
        const analysis = analyzeHitboxes(scene.hitboxes);
        assert.ok(
          analysis.coverage <= 0.75 + 1e-9,
          `${type} seed ${seed} t=${t}: kaplama %75 sınırını aştı (${(analysis.coverage * 100).toFixed(1)}%)`,
        );
        assert.ok(analysis.safeCells >= 1, `${type} seed ${seed} t=${t}: güvenli kare kalmadı`);
        assert.ok(analysis.safeCorridor, 'güvenli koridor mevcut');
        for (const hitbox of scene.hitboxes) {
          assert.ok(Number.isFinite(hitbox.x) && Number.isFinite(hitbox.y), 'sonlu hitbox');
        }
      }
    }
  }

  // İki farklı taş saldırısı aynı anda örneklense bile güvenli alan korunur.
  for (let seed = 1; seed <= 40; seed += 1) {
    for (let pair = 0; pair < PIECE_TYPES.length; pair += 1) {
      const firstType = PIECE_TYPES[pair];
      const secondType = PIECE_TYPES[(pair + 2) % PIECE_TYPES.length];
      const t1 = (seed * 137) % COMBAT_DURATION[firstType];
      const t2 = (seed * 211) % COMBAT_DURATION[secondType];
      const first = buildScene(firstType, seed * 3 + 1, t1, COMBAT_DURATION[firstType], TARGET);
      const second = buildScene(secondType, seed * 7 + 2, t2, COMBAT_DURATION[secondType], TARGET);
      const merged = [...first.hitboxes, ...second.hitboxes];
      const analysis = analyzeHitboxes(merged);
      assert.ok(analysis.safeCells >= 1, `birleşik sahne seed ${seed} güvenli kare bırakmalı`);
      assert.ok(analysis.coverage <= 0.75 + 1e-9, 'birleşik sahne %75 sınırında');
    }
  }
});

test('h) hitbox çarpışma yardımcısı ve boş sahne analizi çalışır', () => {
  const scene = buildScene('king', 42, 1000, COMBAT_DURATION.king, TARGET);
  assert.equal(typeof sceneHitsCircle(scene, 0, 0, 1), 'boolean');
  assert.equal(analyzeHitboxes([]).safeCells, ARENA_COLS * 8);
  assert.equal(computeSafeTiles({ hitboxes: [], visuals: [] }).length, ARENA_COLS * 8);
});
