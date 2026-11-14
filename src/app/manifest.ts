import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ProspectPlus',
    short_name: 'Prospect+',
    description: 'AI-powered CRM for outbound leads management.',
    start_url: '/',
    display: 'standalone',
    background_color: '#d0dfcd',
    theme_color: '#095c7b',
    icons: [
      {
        src: '/icon.jpg',
        sizes: '512x512 192x192',
        type: 'image/jpeg',
      },
    ],
  };
}
