import type { MetadataRoute } from 'next';

// Lets Chrome and Edge install kalNahi as a desktop app with its own window and icon.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'kalNahi AI',
    short_name: 'kalNahi',
    description: 'Delegate a task, review the plan and track the result.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#cfdde3',
    theme_color: '#cfdde3',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
