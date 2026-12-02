import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { GlobalSystemBanner } from '@/components/system/GlobalSystemBanner';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { SupportWidget } from '@/components/support/SupportWidget';
import './globals.css';

export const metadata: Metadata = {
  title: 'LUPUS REGIA — Régie Live-Ops Multi-MJ',
  description: 'Plateforme SaaS & PWA de régie événementielle temps réel pour Loup-Garou GN.',
};

export const viewport: Viewport = {
  themeColor: '#FAF8F5',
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
    <html lang="fr" data-theme="light">
      <body className="min-h-screen antialiased selection:bg-rose-600/20 selection:text-rose-700">
        <Suspense fallback={null}>
          <GlobalSystemBanner />
        </Suspense>
        {children}
        <ThemeToggle />
        <SupportWidget />
      </body>
    </html>
  );
}