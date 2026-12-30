import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { APP_ASSETS } from '../utils/assets';

interface SplashScreenProps {
  onContinue: () => void;
}

export function SplashScreen({ onContinue }: SplashScreenProps) {
  const [progress, setProgress] = useState(18);

  useEffect(() => {
    const step1 = window.setTimeout(() => setProgress(62), 350);
    const step2 = window.setTimeout(() => setProgress(100), 1150);
    const advance = window.setTimeout(() => onContinue(), 1900);
    return () => {
      window.clearTimeout(step1);
      window.clearTimeout(step2);
      window.clearTimeout(advance);
    };
  }, [onContinue]);

  return (
    <main className="relative min-h-screen w-full overflow-hidden bg-[#091b3b] flex items-center justify-center p-6">
      <img
        src={APP_ASSETS.campusHero}
        alt="University campus architecture"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover opacity-35"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-[#091b3b]/80 via-[#0f2b5b]/88 to-[#061229]/95"
      />

      <div className="relative z-10 max-w-md w-full flex flex-col items-center text-center">
        <div className="w-24 h-24 rounded-2xl overflow-hidden shadow-2xl border border-sky-300/25 bg-[#0F2B5B] mb-7">
          <img
            src={APP_ASSETS.collegeCrest}
            alt="Smart College ID Finder crest emblem"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>

        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white mb-3">
          Smart College ID Finder
        </h1>
        <p className="text-sm sm:text-base text-sky-100/80 max-w-sm leading-relaxed mb-8">
          Authorized campus student identification, directory management, and consent-governed verification desk.
        </p>

        <div className="w-full max-w-[240px] h-1.5 rounded-full bg-white/15 overflow-hidden mb-7" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Loading application">
          <div
            className="h-full bg-sky-400 transition-[width] duration-500 ease-out rounded-full"
            style={{ width: `${progress}%` }}
          />
        </div>

        <button
          type="button"
          onClick={onContinue}
          className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-white text-[#0F2B5B] hover:bg-sky-50 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#091b3b]"
        >
          Continue to Sign In
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </main>
  );
}
