import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'LUPUS REGIA — Régie Live-Ops Multi-MJ',
    short_name: 'Lupus Regia',
    description: 'Plateforme SaaS & PWA de régie événementielle temps réel pour Loup-Garou GN.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#09090B',
    theme_color: '#09090B',
    categories: ['games', 'entertainment', 'utilities'],
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}