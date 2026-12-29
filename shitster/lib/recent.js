// De laatst gekozen Deezer-playlists, nieuwste eerst.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_RECENT = 30;

export class RecentLists {
  constructor(file) {
    this.file = file;
    this.items = [];
    this.saving = Promise.resolve();
  }

  async load() {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'));
      if (Array.isArray(data)) this.items = data.filter((x) => /^\d+$/.test(x?.id) && x.name).slice(0, MAX_RECENT);
    } catch (e) {
      if (e.code !== 'ENOENT') console.error(`Eerdere playlists lezen mislukt: ${e.message}`);
    }
    return this;
  }

  add({ id, name, count }) {
    this.items = [{ id: String(id), name, count }, ...this.items.filter((x) => x.id !== String(id))].slice(0, MAX_RECENT);
    return this.save();
  }

  remove(id) {
    this.items = this.items.filter((x) => x.id !== String(id));
    return this.save();
  }

  /** Eerst een tijdelijk bestand, zodat een herstart halverwege niets beschadigt. */
  save() {
    const text = JSON.stringify(this.items);
    this.saving = this.saving.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      await writeFile(`${this.file}.nieuw`, text);
      await rename(`${this.file}.nieuw`, this.file);
    }).catch((e) => console.error(`Playlists bewaren mislukt: ${e.message}`));
    return this.saving;
  }
}
