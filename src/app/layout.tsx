import type { Metadata, Viewport } from 'next';
import './globals.css';
import { GlobalSystemBanner } from '@/components/system/GlobalSystemBanner';

export const metadata: Metadata = {
  title: 'LUPUS REGIA — Régie Live-Ops Multi-MJ',
  description: 'Plateforme SaaS & PWA de régie événementielle temps réel pour Loup-Garou GN.',
};

export const viewport: Viewport = {
  themeColor: '#09090B',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className="dark">
      <body className="min-h-screen bg-[#09090B] text-[#FAFAFA] antialiased selection:bg-rose-600/30 selection:text-rose-200">
        <body className="min-h-screen bg-[#09090B] text-[#FAFAFA] antialiased selection:bg-rose-600/30 selection:text-rose-200">
        <GlobalSystemBanner />
        {children}
      </body>
        {children}
      </body>
    </html>
  );
}