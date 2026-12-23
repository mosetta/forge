import { readFile } from 'node:fs/promises';

/** The forge project's live showcase homepage. */
export async function systemPages({ version, domain = 'mosetta.link' } = {}) {
  const raw = await readFile(new URL('./site-content/home.json', import.meta.url), 'utf8');
  const document = JSON.parse(raw, (key, value) => {
    if ((key === 'reference' || key === 'fallback') && typeof value === 'string' && version) {
      return value.replace(/^@mosetta\/forge@\d+\.\d+\.\d+\//, `@mosetta/forge@${version}/`);
    }
    if (key === 'cabinetOrigin' && typeof value === 'string') return `https://platform.${domain}`;
    if (key === 'projectOrigin' && typeof value === 'string') return `https://forge.${domain}`;
    return value;
  });
  return [{ kind: 'pages', name: 'home', document }];
}
