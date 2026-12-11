import express from 'express';
import { realpath, lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileViews } from './views.js';

export const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
export const viewsDir = fileURLToPath(new URL('../views/', import.meta.url));
export const demoDir = path.resolve('./data/demo');

export function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow, noimageindex',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https: http:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

export const sendView = (filename, status = 200) =>
  (_req, res) => res.status(status).set('Cache-Control', 'no-store').sendFile(path.join(viewsDir, filename));

export async function mountAssets(app) {
  const [renders, styles] = await Promise.all([compileViews(viewsDir), loadStyles()]);
  const sendAsset = filename => (_req, res) => res.sendFile(path.join(publicDir, filename));
  const vue = fileURLToPath(import.meta.resolve('vue/dist/vue.runtime.esm-browser.prod.js'));
  const markdown = fileURLToPath(import.meta.resolve('markdown-it/browser'));
  app.get('/robots.txt', sendAsset('robots.txt'));
  app.get('/vendor/vue.js', (_req, res) => res.sendFile(vue));
  app.get('/vendor/markdown-it.js', (_req, res) => res.type('js').sendFile(markdown));
  app.get('/render/:name.js', (req, res) => {
    const code = renders.get(req.params.name);
    if (code === undefined) return res.sendStatus(404);
    res.type('js').send(code);
  });
  app.get('/style.css', (_req, res) => res.type('css').send(styles));
  app.get('/images/item-placeholder.png', sendAsset('images/item-placeholder.png'));
  const scripts = express.static(path.join(publicDir, 'js'), { index: false, redirect: false });
  app.use('/js', (req, res, next) => {
    if (path.extname(req.path) !== '.js') return next();
    scripts(req, res, next);
  });
}

async function loadStyles() {
  const manifest = await readFile(path.join(publicDir, 'style.css'), 'utf8');
  const files = manifest.trim().split(/\r?\n/).map(line => {
    const match = line.match(/^@import url\("\.\/(css\/[a-z-]+\.css)"\);$/);
    if (!match) throw new Error('Invalid entry in the stylesheet manifest.');
    return match[1];
  });
  const contents = await Promise.all(files.map(file => readFile(path.join(publicDir, file), 'utf8')));
  return contents.join('\n');
}

function isWithin(directory, target) {
  const relative = path.relative(directory, target);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function resolveExistingAncestor(target) {
  try {
    return await realpath(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parent = path.dirname(target);
    if (parent === target) throw error;
    return path.join(await resolveExistingAncestor(parent), path.basename(target));
  }
}

export async function assertPrivatePath(target) {
  const physicalPublicDir = await realpath(publicDir);
  if (isWithin(publicDir, target) || isWithin(physicalPublicDir, await resolveExistingAncestor(target))) {
    throw new Error('AyGift databases must be outside the public directory.');
  }
}

export function serveUploads(imagesFor, { tenant = false } = {}) {
  const filename = tenant ? /^[\da-f-]{36}\.(?:jpg|png|webp)$/ : /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
  return async (req, res, next) => {
    const { name } = req.params;
    if (name.length > 255 || name.startsWith('.') || /[/:\\\x00-\x1f]/.test(name) || !filename.test(name)) {
      return res.sendStatus(404);
    }
    const { directory } = imagesFor(req);
    try {
      // Older Standalone installations can contain manually named image files.
      if (!(await lstat(path.join(directory, name))).isFile()) return res.sendStatus(404);
      res.sendFile(name, {
        root: directory,
        headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
      }, error => {
        if (error) next(error);
      });
    } catch (error) {
      if (error.code === 'ENOENT') return res.sendStatus(404);
      next(error);
    }
  };
}

export function errorResponse(error, req, res, next) {
  if (req.aborted || res.destroyed || error.code === 'ECONNABORTED') return;
  if (res.headersSent) return next(error);
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) {
    // Database errors can carry statement parameters. Log the type and call site only.
    const callsite = error.stack?.split('\n').find(line => line.startsWith('    at '));
    console.error('AyGift request failed:', error.name, callsite?.trim() || '');
  }
  res.status(status).json({ error: status === 500 ? 'Service indisponible.' : 'Requête invalide.' });
}
