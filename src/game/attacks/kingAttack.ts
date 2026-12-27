import { RoyalAttackController } from './royalAttack';

/**
 * Şah saldırısı: Vezirle aynı diziyi kullanır (giriş, soluk kırmızı 8 yön +
 * parlak flaş, 4 eksen, 8 çapraz, son geçiş, piyon halkası). Şah'ın süresi
 * Vezirinkinden uzun olduğu için aynı dizi baştan sona iki kez tekrarlanır;
 * "!" yalnızca ilk girişte gösterilir.
 */
export class KingAttackController extends RoyalAttackController {
  constructor(seed: number, durationMs: number) {
    super('king', seed, durationMs);
  }
}
