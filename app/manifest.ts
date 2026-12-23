import type { MetadataRoute } from 'next';

// "Add to Home Screen" on iPhone opens the site like an app, straight into 3D capture for dealers.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'GALLERY CRYPTO',
    short_name: 'GALLERY CRYPTO',
    start_url: '/capture',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
