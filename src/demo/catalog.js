import { Transaction } from 'sequelize';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { defaultSettings } from '../public/js/settings.js';
import { hashPassword, verifyPassword } from '../sasCredentials.js';

export const demoOwner = 'Nicolas';
const demoPassword = '00000000';

const groups = [
  {
    name: 'Maison & cuisine',
    description: 'Des objets utiles et de belles choses pour la maison.',
    gifts: [
      ['Service à thé en grès', 42, 'Un service vert céladon pour le thé du dimanche.', { photo: 'tea-set', renewed: 0 }],
      ['Lampe de lecture sans fil', 59, 'Une petite lampe rechargeable à lumière chaude.', { photo: 'lamp', renewed: 3 }],
      ['Sirop d’hibiscus', 8.90, 'Pour les limonades maison.', { renewed: 1 }],
      ['Moulin à épices', 24, 'Un moulin manuel avec un réglage fin.', { renewed: 2 }],
      ['Cafetière à piston', 29, 'Pour préparer deux grandes tasses.'],
      ['Planche en noyer', 36, 'Un format compact pour servir à l’apéritif.'],
      ['Carafe en verre', 18, 'Une carafe simple qui passe au lave-vaisselle.'],
      ['Couteau à pain', 25, 'Avec un manche en bois.'],
      ['Bols à ramen', 34, 'Deux grands bols avec des baguettes.'],
      ['Torchons en lin', 15, 'Plutôt olive ou écru.'],
      ['Verres à espresso', 12, 'Deux petits verres à double paroi.'],
      ['Moule à financiers', 17, 'Un moule en métal pour douze pièces.'],
      ['Boîte à thé', 14, 'Une petite boîte hermétique pour le thé en vrac.'],
      ['Balance de cuisine', 22, 'Déjà offerte à Noël.', { owned: true }]
    ]
  },
  {
    name: 'Loisirs & photo',
    description: 'Pour les soirées entre amis et les escapades.',
    gifts: [
      ['Appareil photo instantané', 89, 'Un modèle compact pour garder des souvenirs sur papier.', { photo: 'camera', renewed: 1 }],
      ['Puzzle illustré', 19.90, 'Un paysage de 500 ou 1 000 pièces.', { renewed: 4 }],
      ['Jeu de cartes coopératif', 16, 'Un jeu rapide pour trois à cinq personnes.'],
      ['Carnet de voyage', 12, 'Un carnet A5 à pages unies.'],
      ['Batterie externe', 32, 'Un modèle léger avec USB-C.'],
      ['Trépied de poche', 23, 'Déjà dans le sac photo.', { owned: true }]
    ]
  },
  {
    name: 'Sorties & plein air',
    description: 'Des cadeaux à partager ou à emporter.',
    gifts: [
      ['Bon pour une sortie au musée', null, 'Une exposition à choisir ensemble.', { renewed: 2 }],
      ['Atelier de poterie', 65, 'Une initiation au tournage.'],
      ['Gourde isotherme', 26, 'Un format de 50 cl pour les petites randonnées.'],
      ['Paire de chaussettes de randonnée', 18, 'En laine mérinos, taille 42–44.'],
      ['Couverture de pique-nique', 39, 'Déjà achetée pour les sorties du week-end.', { owned: true }]
    ]
  }
];

const daysAgo = days => new Date(Date.now() - days * 86_400_000);
const photoFiles = {
  'tea-set': '6b2eb169-677b-461e-90df-568ba8e537ef.jpg',
  camera: '4aaa9c53-e57a-4678-961b-92dbbbe59327.jpg',
  lamp: '95289a23-6b13-44dd-8645-5f92aac120ea.jpg'
};

export async function seedDemoCatalog({ sequelize, Category, Item, ItemBook, SiteSettings, images }) {
  await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
    const options = { transaction };
    if (await SiteSettings.findByPk(1, options) || await Category.count(options) || await Item.count(options)) return;

    await mkdir(images.directory, { recursive: true });
    await Promise.all(Object.entries(photoFiles).map(([name, filename]) =>
      copyFile(new URL(`./images/${name}.jpg`, import.meta.url), path.join(images.directory, filename))
    ));

    const categoryOrder = [];
    const ids = new Map();
    for (const { name, description, gifts } of groups) {
      const category = await Category.create({ name, description }, options);
      categoryOrder.push(category.id);
      for (const [name, price, description, { photo, owned = false, renewed } = {}] of gifts) {
        const item = await Item.create({
          name, price, description, owned, category_id: category.id,
          image: photo ? images.urlPrefix + photoFiles[photo] : null,
          link: photo === 'camera' ? 'https://example.com/' : null,
          last_interest_date: renewed === undefined ? null : daysAgo(renewed)
        }, options);
        ids.set(name, item.id);
      }
    }

    const tea = ids.get('Service à thé en grès');
    const camera = ids.get('Appareil photo instantané');
    const lamp = ids.get('Lampe de lecture sans fil');
    const puzzle = ids.get('Puzzle illustré');
    await ItemBook.bulkCreate([
      { item_id: tea, user: 'Camille Martin', date: daysAgo(1) },
      { item_id: camera, user: 'Alex Laurent', date: daysAgo(2) },
      { item_id: camera, user: 'Sam Dubois', date: daysAgo(1) }
    ], options);

    await SiteSettings.create({
      id: 1,
      settings: {
        ...defaultSettings,
        categoryOrder,
        categoryLayout: 'sidebar',
        categoryItemsLayout: 'carousel',
        featuredEnabled: true,
        featuredTitle: 'Mon Top #',
        featuredLayout: 'podium',
        featuredLimit: 3,
        featuredIds: [camera, tea, lamp],
        recentLimit: 7,
        recentEnabled: true,
        recentTitle: 'Mes envies récentes',
        rouletteEnabled: true,
        avoidEnabled: true,
        avoidIntro: 'Si vous hésitez, voici ce que j’utilise peu.',
        avoidGroups: [
          { title: 'Les parfums forts', description: 'Je préfère les versions sans parfum ou très légères.', examples: 'Bougies très parfumées\nParfums d’intérieur' },
          { title: 'Les objets trop encombrants', description: 'J’ai peu de place à la maison.', examples: 'Décoration grand format\nAppareils de cuisine volumineux' }
        ],
        profileCategories: [
          {
            title: 'Ce que j’aime',
            intro: 'Les cadeaux qui servent souvent ou qui se partagent.',
            blocks: [
              { type: 'text', text: 'J’aime la photo argentique, le thé et les randonnées tranquilles.' },
              { type: 'carousel', title: 'Quelques valeurs sûres', itemIds: [tea, camera, puzzle] },
              { type: 'colors', colors: [{ label: 'Sauge', hex: '#77947e' }, { label: 'Bleu ardoise', hex: '#445f7c' }, { label: 'Écru', hex: '#eee1c8' }] }
            ]
          },
          {
            title: 'Mes tailles',
            intro: '',
            blocks: [{
              type: 'table', headers: ['Article', 'Taille'],
              rows: [{ label: 'Haut', value: 'M' }, { label: 'Chaussures', value: '42 EU' }]
            }]
          }
        ],
        guestTabTitles: { profile: 'À propos', avoid: 'À éviter' },
        guestTabIntros: {
          home: 'Des idées pour tous les budgets.',
          owned: 'Les cadeaux que j’ai déjà reçus.',
          roulette: 'Une idée au hasard parmi les cadeaux de la liste.'
        },
        appearance: { ...defaultSettings.appearance, monogram: 'N', footer: 'Liste de démonstration AyGift' },
        welcome: {
          ...defaultSettings.welcome,
          ownerName: demoOwner,
          title: 'Les idées cadeaux de Nicolas',
          description: 'Testez la liste avec le nom Camille Martin pour retrouver une réservation existante.',
          loginDescription: 'Connectez-vous pour gérer la liste de démonstration.'
        }
      }
    }, options);
  });
}

export async function seedSasDemo(sas) {
  const [settings] = await sas.DirectorySettings.findOrCreate({ where: { id: 1 } });
  let account = await sas.Account.findOne({ where: { slug: 'demo' } });
  if (!account) {
    if (settings.demoInitialized) return;
    const [category] = await sas.AccountCategory.findOrCreate({
      where: { nameKey: 'demonstration' },
      defaults: { name: 'Démonstration', displayName: 'Démonstration' }
    });
    [account] = await sas.Account.findOrCreate({
      where: { slug: 'demo' },
      defaults: { name: demoOwner, categoryId: category.id, passwordHash: await hashPassword(demoPassword) }
    });
  } else if (await verifyPassword('000000', account.passwordHash)) {
    const { id, passwordHash, credentialsVersion } = account;
    await sas.Account.update({
      passwordHash: await hashPassword(demoPassword),
      credentialsVersion: credentialsVersion + 1
    }, { where: { id, passwordHash, credentialsVersion } });
  }
  if (!settings.demoInitialized) {
    await seedDemoCatalog(await sas.catalogFor(account));
    await settings.update({ demoInitialized: true });
  }
}
