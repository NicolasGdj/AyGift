import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { compileTemplate } from 'vue/compiler-sfc';

const catalogParts = ['welcome', 'main', 'admin', 'page-dialogs', 'modals', 'bulk', 'notifications'];
const catalogFragments = {
  main: ['header', 'admin-navigation', 'guest'],
  admin: ['admin/security', 'admin/pages', 'admin/categories', 'admin/appearance', 'admin/items']
};

export async function compileViews(viewsDir) {
  const load = name => readFile(path.join(viewsDir, name + '.html'), 'utf8');
  const assemble = async name => {
    let markup = await load('catalog/' + name);
    for (const fragment of catalogFragments[name] || []) {
      const marker = `<!-- ${fragment} -->`;
      if (!markup.includes(marker)) throw new Error(`Missing view fragment ${fragment} in ${name}.`);
      const source = await load('catalog/' + fragment);
      markup = markup.replace(marker, () => source);
    }
    return markup;
  };
  const templates = await Promise.all(catalogParts.map(assemble));
  const components = await readdir(path.join(viewsDir, 'catalog/components'));
  const sources = [
    ['catalog', templates.join('\n')],
    ['sas-admin', await load('sas-admin-content')],
    ...await Promise.all(components.filter(file => file.endsWith('.html')).map(async file =>
      [path.basename(file, '.html'), await load('catalog/components/' + path.basename(file, '.html'))]))
  ];

  // Compile trusted repository templates once. The browser only needs Vue's runtime.
  return new Map(sources.map(([name, source]) => {
    const { code, errors } = compileTemplate({
      source, filename: name + '.html', id: name, isProd: true,
      compilerOptions: { runtimeModuleName: '/vendor/vue.js' }
    });
    if (errors.length) throw new Error(`Invalid view ${name}: ${errors.map(error => error.message || error).join('; ')}`);
    return [name, code];
  }));
}
