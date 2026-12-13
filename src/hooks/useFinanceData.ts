import { useEffect, useState } from 'react';
import { fetchData, useJson } from './useJson';
import type { Company, Country, FxAnnual, IndustryCategory } from '../types/data';

export interface IndustryCompanies {
  industry: IndustryCategory;
  companies: Company[];
}

/** 公開中の業界ごとの企業と、為替・国の一覧をまとめて読む（比較・ランキング用）。 */
export function useFinanceData() {
  const cats = useJson<IndustryCategory[]>('industries/index.json');
  const fx = useJson<FxAnnual>('fx/annual.json');
  const countries = useJson<Country[]>('countries/index.json');
  const [byIndustry, setByIndustry] = useState<IndustryCompanies[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!cats.data) return;
    let alive = true;
    const avail = cats.data.filter((c) => c.status === 'available');
    Promise.all(avail.map((ind) => fetchData<Company[]>(`companies/${ind.industryId}.json`).then((companies) => ({ industry: ind, companies }))))
      .then((r) => alive && setByIndustry(r))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [cats.data]);

  const countryName = (code: string) => countries.data?.find((c) => c.code === code)?.nameJa ?? code;
  return {
    byIndustry,
    fx: fx.data,
    fxError: fx.error,
    countries: countries.data,
    countryName,
    error: error ?? cats.error ?? countries.error,
  };
}
