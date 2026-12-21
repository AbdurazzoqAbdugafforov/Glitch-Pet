import React from 'react';
import { PlayCircle } from 'lucide-react';
import { EggArt } from './EggArt';
import { GiftCoinIcon } from './CreatureArt';
import { PetAvatar } from './PetAvatar';
import { DnaIcon, Sheet, SparkIcon } from './ui';
import { fmt } from '../lib/game';

/** Bottom sheet shown after collecting an expedition. */
export const ExpeditionResult: React.FC<{
  result: { expedition: any; pet: any } | null;
  onClose: () => void;
  t: (k: string) => string;
  /** Set when an ad can still double this result's SPARK. */
  onDouble?: () => void;
  doubleBusy?: boolean;
}> = ({ result, onClose, t, onDouble, doubleBusy }) => {
  const r = result?.expedition?.result;
  const pet = result?.pet;
  return (
    <Sheet open={!!result} onClose={onClose}>
      {r && pet && (
        <div className="space-y-4 text-center">
          <div className="flex justify-center">
            <PetAvatar
              speciesSlug={pet.speciesSlug}
              skin={pet.activeSkin}
              stage={pet.evolutionStage}
              mood={r.success ? 'ecstatic' : 'sad'}
              size={144}
            />
          </div>
          <div>
            <h3 className="font-display text-2xl font-extrabold tracking-tight text-white">
              {r.success ? t('exp_success_title') : t('exp_fail_title')}
            </h3>
            <p className="mt-1 text-sm font-medium text-ink-soft">
              {(r.success ? t('exp_success_desc') : t('exp_fail_desc')).replace('{pet}', pet.nickname)}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="card flex items-center justify-center gap-2 py-3 num text-lg text-gold-light">
              <SparkIcon size={22} />+{fmt(r.sparkDoubled ? r.spark * 2 : r.spark)}
              {r.sparkDoubled && <span className="chip bg-gold/20 px-1.5 py-0.5 text-[11px] text-gold-light">2x</span>}
            </div>
            <div className="card flex items-center justify-center gap-2 py-3 num text-lg text-white">
              <DnaIcon size={22} />+{r.dna}
            </div>
            <div className="card flex items-center justify-center gap-2 py-3 num text-[15px] text-white">
              +{r.xp} XP
            </div>
            <div className="card flex items-center justify-center gap-2 py-3 num text-[15px] text-white">
              <GiftCoinIcon size={20} />+{r.giftCoins}
            </div>
          </div>
          {r.egg && (
            <div className="flex items-center gap-3 rounded-[20px] border border-gold/30 bg-gold/10 p-3 text-left">
              <EggArt tier={r.egg.tier} size={52} />
              <div>
                <div className="font-display text-[15px] font-bold tracking-tight text-gold-light">{t('exp_found_egg')}</div>
                <div className="text-sm font-semibold text-white">{r.egg.name}</div>
              </div>
            </div>
          )}
          {r.leveledUp && (
            <div className="rounded-2xl border border-gold/30 bg-gold/15 py-2.5 font-display text-[15px] font-bold tracking-tight text-gold-light">
              {t('level_up')} · {t('lvl')} {pet.level}
            </div>
          )}
          {onDouble && r.spark > 0 && !r.sparkDoubled && (
            <button
              type="button"
              disabled={doubleBusy}
              className="btn btn-gold w-full py-3.5 text-base"
              onClick={onDouble}
            >
              <PlayCircle className="h-5 w-5" aria-hidden="true" />
              {doubleBusy ? t('ad_loading') : t('ad_double_spark').replace('{n}', fmt(r.spark))}
            </button>
          )}
          <button
            type="button"
            disabled={doubleBusy}
            className={`btn w-full py-3.5 text-base ${onDouble && !r.sparkDoubled ? 'border border-white/10 bg-white/[0.07] text-white' : 'btn-gold'}`}
            onClick={onClose}
          >
            {t('great')}
          </button>
        </div>
      )}
    </Sheet>
  );
};
