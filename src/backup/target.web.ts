import type { SaveTarget } from './save';

type WebDirectory = { getFileHandle(name: string, o: { create: boolean }): Promise<{ createWritable(): Promise<{ write(t: string): Promise<void>; close(): Promise<void> }> }> };

/** Version web (contrôle visuel) : dossier choisi si le navigateur le permet, sinon téléchargement à la place du partage. */
export const saveTarget: SaveTarget = {
  async pickDirectory() {
    const pick = (window as unknown as { showDirectoryPicker?: (o: { mode: string }) => Promise<WebDirectory> }).showDirectoryPicker;
    if (!pick) throw new Error('Choix d’un dossier impossible.');
    const dir = await pick({ mode: 'readwrite' });
    return {
      async write(name, text) {
        const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await out.write(text);
        await out.close();
      },
    };
  },
  async share(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

export function forgetShared(_name: string) {}
