/** A Member Pro plan as GET /api/pro/plans returns it. */
export interface ProPlan {
  id: string;
  name: string;
  price: string;
  /** The price before a discount, shown crossed out. */
  originalPrice?: string;
  period: string;
  cta: string;
  badge?: string;
  /** Drawn as the recommended plan. */
  featured?: boolean;
}

/** pricing.json's copy around the Member Pro plans; the plans and prices come from the server. */
export interface Pricing {
  kicker: string;
  title: string;
  intro: string;
  perks: string[];
}
