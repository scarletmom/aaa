export interface LinkGateText {
  banner: string;
  bannerButton: string;
  title: string;
  intro: string;
  start: string;
  waiting: string;
  get: string;
  loading: string;
  redirecting: string;
  expired: string;
  invalid: string;
  unreachable: string;
  serverError: string;
  noLink: string;
  retry: string;
}

export interface LinkGateSettings {
  countdownSeconds?: number;
  method?: string;
  header?: string;
  scheme?: string;
  allowedOrigins?: string[];
  text?: Partial<LinkGateText>;
}
