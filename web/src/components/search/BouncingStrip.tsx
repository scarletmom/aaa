import MarkerLoop from './MarkerLoop';

const FRAMES = 15;
const MIDDLE = Math.floor(FRAMES / 2);
const WIDTH = 76;
const HEIGHT = 80;

// A ball in one bounce per five frames, squashed where it lands.
function ball(index: number) {
  const phase = (((index - MIDDLE) % 5) + 5) % 5;
  const fall = Math.min(phase, 5 - phase) / 2;
  const landed = fall === 1;
  return { cx: 14 + ((index * 48) / (FRAMES - 1)), cy: 22 + 38 * fall ** 2, rx: landed ? 12 : 9.5, ry: landed ? 7.5 : 9.5 };
}

/** The empty state's film: a ball mid-bounce, with the frame at the top of its arc picked out. */
export default function BouncingStrip() {
  return (
    <div aria-hidden="true" className="relative flex justify-center overflow-hidden py-3">
      <div className="ws-film flex flex-none gap-1 px-1 py-[22px]">
        {Array.from({ length: FRAMES }, (_, index) => (
          <svg key={index} width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="flex-none rounded-[3px] bg-(--film-frame)">
            <path d={`M0 68H${WIDTH}V${HEIGHT}H0z`} fill="#fff" opacity="0.07" />
            <ellipse {...ball(index)} fill={index === MIDDLE ? 'var(--marker)' : '#aab3c8'} />
          </svg>
        ))}
      </div>
      <MarkerLoop width={WIDTH + 30} height={HEIGHT + 30} className="absolute top-1/2 left-1/2 -translate-1/2" />
    </div>
  );
}
