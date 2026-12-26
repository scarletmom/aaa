const button =
  'inline-flex flex-none items-center justify-center gap-2 rounded-xl font-semibold whitespace-nowrap transition-[background-color,filter,scale] duration-150 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50';

/** The one thing to do on a page. */
export const primaryButton = `${button} h-14 bg-marker px-6 text-[17px] text-marker-ink hover:brightness-105`;
const quiet = `${button} bg-surface-2 text-fg hover:bg-line`;
export const quietButton = `${quiet} h-11 px-4 text-[15px]`;
/** Beside or under a primary button. */
export const largeQuietButton = `${quiet} h-14 px-6 text-[16px]`;
/** Pro upgrades; a smaller primary button. */
export const proButton = `${button} h-11 bg-marker px-5 text-[15px] text-marker-ink hover:brightness-105`;
export const iconButton = 'grid size-11 flex-none place-items-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-fg';

/** Around a text input that has buttons inside. */
export const inputBox = 'flex h-14 min-w-0 items-center rounded-2xl border border-line bg-surface pr-1.5 pl-4 transition-colors focus-within:border-fg';
export const inputText = 'h-full min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted';

export const chip =
  'inline-flex h-10 flex-none items-center gap-2 rounded-full bg-surface px-4 text-[14.5px] font-semibold whitespace-nowrap text-fg-2 transition-colors hover:text-fg aria-[current=page]:bg-fg aria-[current=page]:text-bg aria-pressed:bg-fg aria-pressed:text-bg';
export const card = 'rounded-2xl bg-surface sm:rounded-3xl';
export const sectionTitle = 'title text-[20px] sm:text-[22px]';
