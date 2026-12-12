// Candidates for the market map: about 150 large US stocks with their GICS sector.
// Finnhub's index constituents are a paid endpoint, so the list is static. The map ranks the
// candidates live (shares x price), so it only needs a review now and then, for example when a
// company enters the top 100. Only US listings, one share class per company (GOOGL yes, GOOG no).

export const SECTORS = ["tech", "communication", "consumer_disc", "consumer_staples", "health", "financials", "industrials", "energy", "materials", "utilities", "real_estate"] as const;
export type Sector = (typeof SECTORS)[number];

const BY_SECTOR: Record<Sector, string> = {
  tech: "AAPL MSFT NVDA AVGO ORCL CRM AMD ADBE CSCO ACN IBM QCOM TXN INTU NOW AMAT MU LRCX KLAC ANET PANW PLTR APH SNPS CDNS ADI INTC CRWD",
  communication: "GOOGL META NFLX DIS TMUS T VZ CMCSA CHTR EA TTWO",
  consumer_disc: "AMZN TSLA HD MCD LOW BKNG TJX SBUX NKE ABNB CMG ORLY MAR GM F DASH ROST",
  consumer_staples: "WMT COST PG KO PEP PM MO MDLZ CL TGT KMB MNST KR",
  health: "LLY JNJ ABBV UNH MRK TMO ABT ISRG AMGN PFE DHR GILD BSX SYK VRTX REGN MDT CVS BMY ELV CI ZTS HCA MCK",
  financials: "BRK.B JPM V MA BAC WFC GS MS AXP C SCHW BLK SPGI PGR CB MMC USB PNC ICE CME COF AON MCO",
  industrials: "GE CAT RTX UBER HON UNP BA DE LMT ETN ADP WM GEV PH TT NOC UPS GD CTAS EMR FDX CSX",
  energy: "XOM CVX COP WMB EOG SLB KMI OKE PSX MPC",
  materials: "LIN SHW FCX APD ECL NEM",
  utilities: "NEE SO DUK CEG AEP D SRE VST",
  real_estate: "PLD AMT EQIX WELL SPG O PSA DLR",
};

export const UNIVERSE: { symbol: string; sector: Sector }[] = (Object.entries(BY_SECTOR) as [Sector, string][]).flatMap(
  ([sector, list]) => list.split(" ").map((symbol) => ({ symbol, sector })),
);
