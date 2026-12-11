const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => value.replace(/[&<>"']/g, character => htmlEntities[character]);

export function renderCatalogDirectory(accounts) {
  if (!accounts.length) return '<p class="empty-state">Aucun catalogue pour le moment.</p>';
  const groups = Map.groupBy(accounts, account => account.categoryId);
  const unassigned = groups.get(null);
  groups.delete(null);
  if (unassigned) groups.set(null, unassigned);
  return Array.from(groups.values(), group => {
    const title = group[0].category.displayName;
    const heading = title ? `<h2>${escapeHtml(title)}</h2>` : '';
    const cards = group.map(({ name, slug }) => `
      <li><a class="sas-catalog-card" href="/${encodeURIComponent(slug)}">
        <strong>${escapeHtml(name)}</strong>
        <span>/${escapeHtml(slug)}</span>
      </a></li>`).join('');
    return `<div class="sas-catalog-group">${heading}<ul class="sas-catalog-grid">${cards}</ul></div>`;
  }).join('');
}

