import type { MetadataRoute } from 'next';

// "Add to Home Screen" on iPhone opens the site as an app with its own tab bar.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'GALLERY CRYPTO',
    short_name: 'GALLERY CRYPTO',
    id: '/',
    start_url: '/',
    scope: '/',
    description: 'Rare vintage, art and collaborations with a permanent record.',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
