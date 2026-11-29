export interface PricingPlan {
  name: string;
  price: string;
  period: string;
  cta: string;
  badge?: string;
  /** Drawn as the recommended plan. */
  featured?: boolean;
}

/** A pricing.json section: the Member Pro plans. */
export interface Pricing {
  kicker: string;
  title: string;
  intro: string;
  perks: string[];
  plans: (PricingPlan & { id: string })[];
}
