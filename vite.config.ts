import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// L'interface est une page statique : en production, Electron la charge depuis dist/interface.
// Chemins absolus : Vite lit `root` par rapport au dossier courant, pas à ce fichier.
export default defineConfig({
  root: fileURLToPath(new URL('./src/interface', import.meta.url)),
  base: './',
  build: {
    outDir: fileURLToPath(new URL('./dist/interface', import.meta.url)),
    emptyOutDir: true,
  },
  server: { host: '127.0.0.1' },
});
