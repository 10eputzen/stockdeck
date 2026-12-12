import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LOCALE } from "../i18n";
import { breadth } from "../watchlist/heat";
import { mapHeight } from "./layout";
import { MarketMap } from "./MarketMap";
import { useMarketMap } from "./useMarketMap";

const pctFmt = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2, minimumFractionDigits: 2, signDisplay: "exceptZero" });
const timeFmt = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" });
const nyFmt = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });
const dateFmt = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", timeZone: "America/New_York" });

/** Market tab: map of the largest US stocks by sector. */
export function MarketPage({ narrow, onOpen }: { narrow: boolean; onOpen: (symbol: string) => void }) {
  const { t } = useTranslation();
  const { data, state, refreshing, reload } = useMarketMap();
  const [top, setTop] = useState<50 | 100>(50);
  // Phones always show the top 50
  const count = narrow ? 50 : top;
  const items = useMemo(() => data?.items.slice(0, count) ?? [], [data, count]);
  const b = useMemo(() => breadth(items.map((i) => i.change_pct)), [items]);
  const asOf = data ? new Date(data.as_of) : null;

  return (
    <section className="mpage-market">
      <div className={`refreshbar ${refreshing ? "on" : ""}`} aria-hidden="true" />
      <div className="listhead">
        <h1>{t("market.title")}</h1>
        {!narrow && (
          <div className="seg" role="group" aria-label={t("market.count")}>
            {([50, 100] as const).map((n) => (
              <button key={n} className={top === n ? "on" : ""} aria-pressed={top === n} onClick={() => setTop(n)}>
                {t("market.top", { n })}
              </button>
            ))}
          </div>
        )}
        <button className={`ghost iconbtn refreshbtn ${refreshing ? "spin" : ""}`} onClick={reload} aria-label={t("watchlist.refresh")} title={t("watchlist.refresh")}>
          <span><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.5-5.8" /><path d="M20 4v5h-5" /></svg></span>
        </button>
      </div>
      {state === "loading" && <div className="mm sk-map" style={{ height: mapHeight(window.innerWidth, narrow, window.innerHeight, 170) }} aria-hidden="true" />}
      {state === "error" && <p className="muted">{t("market.error")}</p>}
      {state === "ok" && !items.length && <p className="muted">{t("market.empty")}</p>}
      {state === "ok" && items.length > 0 && asOf && (
        <>
          <p className="heat-breadth muted small" aria-live="polite">
            <span className="up">▲ {b.up}</span> <span className="down">▼ {b.down}</span>
            {b.avg != null && <span> · {t("heatmap.avg", { pct: `${pctFmt.format(b.avg)} %` })}</span>}
            <span className="mm-asof">
              {data?.session === "closed"
                ? t("market.closeOf", { date: dateFmt.format(asOf) })
                : narrow
                  ? t("market.asOfShort", { time: timeFmt.format(asOf) })
                  : t("market.asOf", { time: timeFmt.format(asOf), ny: nyFmt.format(asOf) })}
            </span>
          </p>
          <MarketMap items={items} narrow={narrow} onOpen={onOpen} />
        </>
      )}
    </section>
  );
}
