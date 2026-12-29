import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { trackCtaClick } from '@/lib/analytics';

const BUITENBANEN_URL = 'https://buitenbanen.nl/hybride-buitenbanen';

/**
 * "Look beyond the office" strip linking to our Dutch sister site
 * buitenbanen.nl (outdoor work for hbo-level office workers). Dutch only: the
 * site has no English version, so other languages render nothing (en/landing.json
 * has the keys only because localeGuard.test.ts wants both files equal). A plain link without nofollow, because it is
 * also meant as a backlink.
 */
const OutdoorBand: React.FC = () => {
  const { t, i18n } = useTranslation('landing');
  if (!i18n.language?.startsWith('nl')) return null;

  return (
    <section className="bg-[#F4ECDA] text-[#122E3B] py-12 md:py-14 border-y border-[#C9B690]/60">
      <div className="lp-container">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-6 md:gap-10">
          <div>
            <div className="lp-eyebrow text-[#1F8282] mb-3">{t('outdoorBand.eyebrow')}</div>
            <h2
              className="font-heading font-bold leading-[1.2] mb-2"
              style={{ fontSize: 'clamp(20px, 1.8vw, 26px)', letterSpacing: '-0.012em' }}
            >
              {t('outdoorBand.title')}
            </h2>
            <p className="text-[15px] text-[#374151] max-w-2xl">{t('outdoorBand.body')}</p>
          </div>
          <a
            href={BUITENBANEN_URL}
            onClick={() => trackCtaClick('outdoor_band')}
            className="lp-btn-primary lp-btn-outline shrink-0 self-start md:self-auto"
          >
            {t('outdoorBand.cta')}
            <ArrowRight size={18} strokeWidth={2.4} />
          </a>
        </div>
      </div>
    </section>
  );
};

export default OutdoorBand;
