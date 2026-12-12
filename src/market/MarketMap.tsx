import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LOCALE } from "../i18n";
import type { MarketItem } from "../lib/supabase";
import { heatLevel } from "../watchlist/heat";
import { Logo } from "../ui/Logo";
import { layoutMarket, mapHeight, type Tile } from "./layout";

const pctFmt = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2, minimumFractionDigits: 2, signDisplay: "exceptZero" });
const priceFmt = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD" });
const capFmt = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });

/** Treemap of the largest US stocks: area = market cap, colour = change today. */
export function MarketMap({ items, narrow, onOpen }: { items: MarketItem[]; narrow: boolean; onOpen: (symbol: string) => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // Measure width and the room below the map; recompute in the next frame after a resize
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const w = Math.floor(el.clientWidth);
      const top = el.getBoundingClientRect().top + window.scrollY;
      const h = mapHeight(w, narrow, window.innerHeight, top);
      setSize((old) => (old && old.w === w && old.h === h ? old : { w, h }));
    };
    measure();
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    window.addEventListener("resize", schedule);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", schedule);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [narrow]);

  const sectors = useMemo(
    () => (size && size.w > 0 ? layoutMarket(items, { x: 0, y: 0, w: size.w, h: size.h }, narrow ? 80 : 40) : []),
    [items, size, narrow],
  );

  return (
    <div className="mm" ref={ref} style={size ? { height: size.h } : undefined} data-testid="market-map">
      {sectors.map((s) => (
        <section key={s.sector} className="mm-sector" aria-label={t(`market.sector.${s.sector}`)}>
          {s.label && (
            <h2 className="mm-title" style={{ left: s.x, top: s.y, width: s.w }}>
              {t(`market.sector.${s.sector}`)}
            </h2>
          )}
          {s.tiles.map((i) => (
            <MapTile key={i.symbol} tile={i} onOpen={onOpen} />
          ))}
        </section>
      ))}
    </div>
  );
}

function MapTile({ tile: i, onOpen }: { tile: Tile; onOpen: (symbol: string) => void }) {
  const { t } = useTranslation();
  const lvl = heatLevel(i.change_pct) ?? 0;
  const dir = i.change_pct > 0 ? "up" : i.change_pct < 0 ? "down" : "flat";
  const style = {
    left: i.x,
    top: i.y,
    width: i.w,
    height: i.h,
    ...(dir === "flat" ? {} : { ["--heat" as string]: `${Math.round(12 + lvl * 58)}%` }),
  };
  // Content by size: ticker and change; from 72 x 56 also logo; from 90 x 64 / 140 x 90 larger type and price
  const text = i.w >= 48 && i.h >= 32;
  // Smaller tiles still show the ticker when it fits (11 px monospace, about 7 px per letter)
  const tickerOnly = !text && i.w >= i.symbol.length * 7 + 6 && i.h >= 16;
  const logo = i.w >= 72 && i.h >= 56;
  const step = i.w >= 140 && i.h >= 90 ? "l" : i.w >= 90 && i.h >= 64 ? "m" : "s";
  const label = t("market.tile", {
    name: i.name ?? i.symbol,
    symbol: i.symbol,
    pct: `${pctFmt.format(i.change_pct)} %`,
    price: priceFmt.format(i.price),
    cap: capFmt.format(i.cap),
  });
  return (
    <button className={`mm-tile ${dir} s-${step}`} style={style} onClick={() => onOpen(i.symbol)} title={label} aria-label={label}>
      {tickerOnly && <span className="mm-sym">{i.symbol}</span>}
      {text && (
        <>
          <span className="mm-head">
            {logo && <Logo symbol={i.symbol} url={i.logo} size={step === "l" ? 28 : 20} />}
            <span className="mm-sym">{i.symbol}</span>
          </span>
          <span className="mm-pct num">{pctFmt.format(i.change_pct)} %</span>
          {step === "l" && <span className="mm-price num">{priceFmt.format(i.price)}</span>}
        </>
      )}
    </button>
  );
}
