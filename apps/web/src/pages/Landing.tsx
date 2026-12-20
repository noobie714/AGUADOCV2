import { Link } from 'react-router-dom';

export function LandingPage() {
  return (
    <div className="bg-[#f2f6fb] text-[#0f1c2e]">
      {/*
        Banner asset is wide/short (1024×341). Stretching it full-width looks soft.
        Instead: full-bleed photo crop + crisp brand panel = stronger hero.
      */}
      <section className="relative min-h-[calc(100dvh-56px)] overflow-hidden bg-[#0d3d82]">
        {/* Photo plane — edge to edge, framed by brand side */}
        <div className="absolute inset-0">
          <img
            src="/aguadoc-banner.jpg"
            alt=""
            aria-hidden
            className="h-full w-full scale-105 object-cover object-[78%_42%] sm:object-[72%_40%]"
            width={1024}
            height={341}
            fetchPriority="high"
          />
          {/* Deep brand wash on the left so type stays sharp */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#0a2f6b] via-[#0d3d82]/92 to-[#0d3d82]/25 sm:via-[#0d3d82]/85 sm:to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#071f46]/55 via-transparent to-[#071f46]/25" />
        </div>

        <div className="relative z-10 mx-auto flex min-h-[calc(100dvh-56px)] max-w-6xl flex-col justify-center px-5 py-16 sm:px-8 lg:px-10">
          <div className="max-w-lg">
            <p className="text-[12px] font-bold tracking-[0.22em] text-[#7ec8ff] uppercase">
              Water Refilling Station
            </p>

            <h1 className="mt-3 font-display text-[clamp(3.25rem,10vw,5.75rem)] font-semibold leading-[0.9] tracking-[-0.03em] text-white">
              Agua
              <span className="text-[#5ec8f2]">Doc</span>
            </h1>

            <p className="mt-5 text-[1.35rem] font-semibold leading-snug text-[#ffe566] sm:text-[1.5rem]">
              Malinis · Abot-Kaya · Mapagkakatiwalaan
            </p>

            <p className="mt-4 max-w-sm text-[1.02rem] leading-relaxed text-white/88">
              Purified drinking water — refill at the station or get it delivered to your door.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/register"
                className="inline-flex items-center justify-center rounded-md bg-white px-6 py-3 text-sm font-bold text-[#0d3d82] shadow-[0_12px_30px_-12px_rgba(0,0,0,0.45)] transition hover:bg-[#eaf4ff]"
              >
                Create account
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center justify-center rounded-md border border-white/55 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/18"
              >
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20 lg:px-10">
        <div className="max-w-xl">
          <h2 className="font-display text-3xl font-semibold tracking-tight text-[#0f1c2e] sm:text-4xl">
            Order. Ride. Arrive.
          </h2>
          <p className="mt-4 text-[1.05rem] leading-relaxed text-[#4b6078]">
            Drop a pin for delivery, pay with GCash, Maya, or cash, and follow your rider on the map.
            Prefer the station? Walk in anytime.
          </p>
        </div>

        <ol className="mt-12 grid gap-0 border-t border-[#d4e2f2] md:grid-cols-3">
          {[
            {
              title: 'Request',
              body: 'Choose refill or a new gallon. Pin your door, or mark it as walk-in.',
            },
            {
              title: 'Rider',
              body: 'A station rider claims the job, picks up empties when needed, and heads your way.',
            },
            {
              title: 'Track',
              body: 'When it’s out for delivery, watch the live route until the water arrives.',
            },
          ].map((item, i) => (
            <li
              key={item.title}
              className="border-b border-[#d4e2f2] py-8 md:border-b-0 md:border-r md:px-8 md:py-10 md:first:pl-0 md:last:border-r-0 md:last:pr-0"
            >
              <span className="text-sm font-semibold text-[#7f9bbb]">
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3 className="mt-3 font-display text-2xl font-semibold text-[#0f1c2e]">{item.title}</h3>
              <p className="mt-3 text-[0.95rem] leading-relaxed text-[#4b6078]">{item.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-[#0d3d82]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-12 sm:flex-row sm:items-center sm:px-8 lg:px-10">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Fresh, clean water for your family
            </h2>
            <p className="mt-2 text-white/80">
              From ₱5 / gallon · Home delivery · Call 0995-123-4567 · Open 7AM–7PM
            </p>
          </div>
          <Link
            to="/register"
            className="inline-flex items-center justify-center rounded-md bg-white px-6 py-3 text-sm font-bold text-[#0d3d82] transition hover:bg-[#eaf4ff]"
          >
            Get started
          </Link>
        </div>
      </section>
    </div>
  );
}
