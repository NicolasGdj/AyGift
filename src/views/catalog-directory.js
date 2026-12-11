const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => value.replace(/[&<>"']/g, character => htmlEntities[character]);

export function renderCatalogDirectory(template, title, accounts) {
  return template.replace(/<!-- (directory title|catalogs) -->/g, (_marker, name) =>
    name === 'catalogs' ? renderCatalogGroups(accounts) : escapeHtml(title));
}

function renderCatalogGroups(accounts) {
  if (!accounts.length) return '<p class="empty-state">Aucun catalogue pour le moment.</p>';
  const groups = Map.groupBy(accounts, account => account.categoryId);
  const unassigned = groups.get(null);
  groups.delete(null);
  if (unassigned) groups.set(null, unassigned);
  return Array.from(groups.values(), (group, index) => {
    const category = group[0].category;
    const heading = category.displayName ? `<h2>${escapeHtml(category.displayName)}</h2>` : '';
    const description = category.description ? `<p class="sas-group-description">${escapeHtml(category.description)}</p>` : '';
    const header = heading || description ? `<header class="sas-group-header">${heading}${description}</header>` : '';
    const divider = index > 0 && (group[0].categoryId === null || category.divider) ? ' data-divider' : '';
    const cards = group.map(({ name, slug, description }) => `
      <li><a class="sas-catalog-card" href="/${encodeURIComponent(slug)}">
        <strong>${escapeHtml(name)}</strong>
        ${description ? `<span>${escapeHtml(description)}</span>` : ''}
      </a></li>`).join('');
    return `<div class="sas-catalog-group"${divider}>${header}<ul class="sas-catalog-grid">${cards}</ul></div>`;
  }).join('');
}

