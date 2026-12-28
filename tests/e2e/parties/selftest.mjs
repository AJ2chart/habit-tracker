import { detect } from '../detecteurs.mjs';
import { databaseTest, isolationTest } from '../isolement.mjs';
import { OUT, VIEWPORTS, report } from '../outils.mjs';

// ——— Vérification des détecteurs sur de vrais bugs (règle 4) ———
export async function selfTest(browser) {
  const page = await browser.newPage({ viewport: VIEWPORTS.telephone });
  const cases = {
    'défilement latéral': '<div style="width:600px">large</div>',
    'débordement bloc': '<div style="overflow:visible;width:100px"><div style="position:relative;left:350px;width:100px">sort</div></div>',
    'texte coupé en silence': '<div style="width:80px;height:20px;overflow:hidden">un texte bien trop long pour cette petite boîte de rien du tout</div>',
    'bloc coupé en silence': '<div style="width:100px;overflow:hidden;border-radius:10px"><div style="display:flex"><span style="flex-shrink:0;width:90px">a</span><span style="flex-shrink:0;width:40px;height:10px;border:1px solid"></span></div></div>',
    'texte court tronqué': '<div style="width:30px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Valider</div>',
    'indication coupée': '<input placeholder="Ajouter une tâche" style="width:60px">',
    'mot qui déborde': '<div style="width:100px">Anticonstitutionnellementpasdutout</div>',
    'bouton en pilule': '<div role="button" style="width:120px;height:44px;border:1px solid;border-radius:22px">Modifier</div>',
    'contraste faible': '<script>document.body.dataset.contraste = 1</script><div style="background-image:linear-gradient(180deg, #1F2023, #18191C)"><span style="color:#E5484D">en baisse</span></div>',
    'texte « undefined »': '<p>Durée : undefined</p>',
    'texte « NaN »': '<p>NaN %</p>',
    'pluriel faux': '<p>1 jours</p>',
    'singulier faux': '<p>3 nuit</p>',
  };
  const ok = [];
  for (const [kind, html] of Object.entries(cases)) {
    await page.setContent(`<body style="margin:0">${html}</body>`);
    const found = await page.evaluate(detect);
    if (!found.some(([k]) => k === kind)) report('auto-test des détecteurs', 'détecteur aveugle', `« ${kind} » n'a pas vu son bug`);
    else ok.push(kind);
  }
  await page.setContent('<body style="margin:0"><p>3 jours, 1 jour, 0 note, 0,5 réveil, 2,1 réveils, une page propre</p><div style="width:100px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical"><span>Un texte coupé avec des points de suspension, coupure visible et voulue</span></div><div style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Un nom vraiment très long dans une colonne étroite qui continue bien au-delà de l’écran de trois cent quatre-vingt-treize pixels de large</div></body>');
  const clean = await page.evaluate(detect);
  // Boutons permis : rectangle arrondi, rond à icône ; textes d'Analyse assez contrastés.
  await page.setContent('<body data-contraste="1" style="margin:0;background:#1F2023;color:#FF8A75"><div role="button" style="width:120px;height:44px;border:1px solid;border-radius:12px">Modifier</div><div role="button" style="width:44px;height:44px;border:1px solid;border-radius:22px">8</div></body>');
  clean.push(...(await page.evaluate(detect)));
  if (clean.length) report('auto-test des détecteurs', 'faux positif', JSON.stringify(clean));
  // Défilement de côté : un panneau marqué comme voulu passe, le même sans marque est signalé.
  const panel = (mark) => `<body style="margin:0"><div ${mark} style="width:200px;overflow-x:auto"><div style="display:flex;width:600px"><span>Tous</span><span>Avec sport</span></div></div></body>`;
  await page.setContent(panel('data-defile="lateral"'));
  const marked = await page.evaluate(detect);
  if (marked.length) report('auto-test des détecteurs', 'faux positif', `panneau marqué « défilement voulu » : ${JSON.stringify(marked)}`);
  await page.setContent(panel(''));
  if (!(await page.evaluate(detect)).some(([k]) => k === 'défilement latéral')) report('auto-test des détecteurs', 'détecteur aveugle', 'un panneau qui défile de côté sans marque n’est plus signalé');
  // Décor du ciel : un soleil au bord passe, le même sans marque est signalé, et un texte posé dans le décor aussi.
  const decor = (mark, text = '') => `<body style="margin:0"><div ${mark} style="width:200px;height:100px;overflow:hidden;position:relative"><div style="position:absolute;left:160px;width:80px;height:80px;background:#FFD23F">${text}</div></div></body>`;
  await page.setContent(decor('data-decor="ciel"'));
  if ((await page.evaluate(detect)).length) report('auto-test des détecteurs', 'faux positif', 'le soleil au bord du ciel est signalé');
  for (const html of [decor(''), decor('data-decor="ciel"', 'Temps libre')]) {
    await page.setContent(html);
    if (!(await page.evaluate(detect)).some(([k]) => k === 'bloc coupé en silence')) report('auto-test des détecteurs', 'détecteur aveugle', 'un bloc rogné n’est plus signalé (décor du ciel)');
  }
  // Contraste sur un ciel (lot 49) : le même texte clair passe en haut, sur le noir, et reste signalé en bas, sur l'orange.
  const onSky = (top) => `<body data-contraste="1" style="margin:0"><div style="position:relative;height:300px;background-image:linear-gradient(180deg, #121110 0%, #33240F 45%, #A5641B 82%)"><div style="position:absolute;top:${top}px;color:#D5D1C7">Nuits courtes</div></div></body>`;
  await page.setContent(onSky(100));
  if ((await page.evaluate(detect)).length) report('auto-test des détecteurs', 'faux positif', 'texte clair en haut d’un ciel sombre signalé');
  await page.setContent(onSky(260));
  if (!(await page.evaluate(detect)).some(([k]) => k === 'contraste faible')) report('auto-test des détecteurs', 'détecteur aveugle', 'texte clair sur le bas orange du ciel plus signalé');
  await page.close();
  await isolationTest(report, OUT);
  await databaseTest(report);
  console.log(`Détecteurs vérifiés sur un vrai bug : ${ok.length}/${Object.keys(cases).length}`);
}
