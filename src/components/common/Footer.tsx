import React from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';
import logoImg from '../../assets/logo-optimized.jpeg';
import { getWhatsAppUrl } from '../../lib/whatsapp';

const WhatsAppIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2Zm5.75 14.01c-.24.68-1.4 1.3-1.95 1.38-.51.07-1.15.1-1.85-.12-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.27-5.06-4.47-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.38.79-.38.2 0 .4 0 .57.01.18.01.43-.07.67.51.24.59.84 2.05.91 2.2.07.15.12.33.02.53-.1.2-.15.33-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.77 1.27 1.66 2.06 1.14 1.02 2.1 1.33 2.4 1.48.3.15.48.13.66-.08.18-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.34.07.12.07.7-.17 1.38Z" />
  </svg>
);

const TikTokIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.7a8.18 8.18 0 0 0 4.76 1.52v-3.4a4.85 4.85 0 0 1-1-.13Z" />
  </svg>
);

export const Footer: React.FC = () => {
  const { storeSettings } = useStore();

  return (
    <footer className="border-t border-[var(--border-color)] bg-[var(--bg-soft)] text-[var(--text-muted)]">
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xs">
            <Link to="/" className="inline-flex items-center gap-3 text-[var(--text-primary)]">
              <img
                src={storeSettings.storeLogo || logoImg}
                onError={(event) => { (event.currentTarget as HTMLImageElement).src = logoImg; }}
                alt={storeSettings.storeName}
                className="h-8 w-8 rounded-full border border-[var(--border-color)] bg-[var(--bg-card)] object-contain p-1"
              />
              <span className="font-serif text-base font-bold tracking-[0.02em]">{storeSettings.storeName}</span>
            </Link>
          </div>

          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:justify-end" aria-label="Footer links">
            <Link to="/about" className="transition hover:text-[var(--accent)]">About</Link>
            <Link to="/faq" className="transition hover:text-[var(--accent)]">FAQs</Link>
            <Link to="/feedback" className="transition hover:text-[var(--accent)]">Feedback</Link>
            <Link to="/contact" className="transition hover:text-[var(--accent)]">Contact</Link>
            <Link to="/delivery-returns" className="transition hover:text-[var(--accent)]">Delivery &amp; returns</Link>
            <a href={getWhatsAppUrl(storeSettings.whatsappNumber)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 transition hover:text-[#189a51]"><WhatsAppIcon className="h-3.5 w-3.5 text-[#1FAE5B]" /> WhatsApp</a>
            <a href="https://www.tiktok.com/@cr.cosmetics.andessenti3" target="_blank" rel="noopener noreferrer" aria-label="Visit CR Cosmetics and Essentials on TikTok" className="inline-flex items-center gap-1.5 transition hover:text-[var(--accent)]"><TikTokIcon className="h-3.5 w-3.5" /> TikTok</a>
          </nav>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--border-color)] pt-3 text-[10px] uppercase tracking-[0.12em] text-[var(--text-subtle)]">
          <span>© {new Date().getFullYear()} {storeSettings.storeName}</span>
          <div className="flex gap-3 normal-case tracking-normal">
            <Link to="/terms" className="hover:text-[var(--accent)]">Terms</Link>
            <Link to="/privacy" className="hover:text-[var(--accent)]">Privacy</Link>
          </div>
        </div>
      </div>
    </footer>
  );
};
